const SUPABASE_URL = 'https://rrxzqyrkgpypftoltori.supabase.co/rest/v1/';
const SUPABASE_ANON_KEY = 'sb_publishable_wHGC2lo6nmjBM6T1aJ9SLQ_dsul_xxU';
const EDGE_FUNCTION_URL = 'https://rrxzqyrkgpypftoltori.supabase.co/functions/v1/github-auth';

const DB = 'your-database-name';

let currentUser = null;
let pollTimer = null;

const authModal = document.getElementById('auth-modal');
const deviceCodeE1 = authModal.querySelector('#device-code');
const authBtn = document.querySelector('#auth-area button');
const navAbout = document.querySelectorAll('#nav button')[0];
const navForum = document.querySelectorAll('#nav button')[1];
const aboutPage = document.getElementById('about-page');
const forumPage = document.getElementById('forum-page');
const composeBox = document.getElementById('compose-box');
const textArea = composeBox.querySelector('textarea');
const submitBtn = composeBox.querySelector('button');
const postsList = document.getElementById('posts-list');

function showPage(page) {
    aboutPage.style.display = page === 'about' ? '' : 'none';
    forumPage.style.display = page === 'forum' ? '' : 'none';
}

navAbout.addEventListener('click', () => showPage('about'));
navForum.addEventListener('click', () => {
    showPage('forum');
    loadPosts();
});

showPage('about');
composeBox.style.display = 'none';

(async function restoreSession() {
    const saved = localStorage.getItem('ha_user');
    const token = localStorage.getItem('ha_token');
    if (saved && token) {
        currentUser = JSON.parse(saved);
        updateAuthUI();
    }
})();

authBtn.addEventListener('click', () => {
    if (currentUser) {
        signOut();
    } else {
        startDeviceFlow();
    }
});

async function startDeviceFlow() {
    try {
        const res = await fetch(EDGE_FUNCTION_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'start' }),
        });
        const data = await res.json();

        deviceCodeE1.textContent = data.user_code;
        authModal.classList.add("visible");

        window.open(data.verification_uri, '_blank');

        const intervalMs = (data.interval || 5) * 1000;

        pollTimer = setInterval(async () => {
            await pollForToken(data.device_code);
        }, intervalMs);

        setTimeout(() => {stopPolling("expired"), data.expires_in * 1000});

    } catch (err) {
        console.error('Device flow start failed:', err);
        alert('Could not connect to Github. Check your network and try again.');
    }
}

async function pollForToken(deviceCode) {
    try {
        const res = await fetch(EDGE_FUNCTION_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'poll', device_code}),
        });
        const data = await res.json();

        if (data.access_token) {
            stopPolling();
            await finalizeAuth(data.access_token);
            return;
        }

        switch (data.error) {
            case 'authorization_pending': break;
            case 'slow_down': break;
            case 'expired_token': stopPolling("Your sign-in session has expired."); break;
            case 'access_denied': stopPolling("You denied the sign-in request."); break;
            default:
                if (data.error) {
                    stopPolling("Authentication failed: " + data.error);
                }
        }
    } catch (err) {
        console.error('Poll error:', err);
    }
}

function stopPolling(errorMsg) {
    clearInterval(pollTimer);
    pollTimer = null;
    authModal.classList.remove("visible");
    if (errorMsg && errorMsg !== "Your sign-in session has expired.") {
        alert(errorMsg);
    } else if (errorMsg === "Your sign-in session has expired.") {
        alert('Your sign-in session has expired. Please sign in again.');
    }
}

async function finalizeAuth(accesstoken) {
    try {
        const res = await fetch("https://api.github.com/user", {
            headers: { Authorization: `Bearer ${accesstoken}` },
        });
        const user = await res.json();

        currentUser = {
            login: user.login,
            avatar_url: user.avatar_url,
            id: String(user.id),
        };

        localStorage.setItem('ha_token', accesstoken);
        localStorage.setItem('ha_user', JSON.stringify(currentUser));

        authModal.classList.remove("visible");
        updateAuthUI();
        showPage('forum');
        loadPosts();
    } catch (err) {
        console.error("Could not fetch GitHub profile:", err);
        alert('Signed in, but could not load your profile. Check your network and try again.');
    }
}

function signOut() {
    localStorage.removeItem('ha_token');
    localStorage.removeItem('ha_user');
    currentUser = null;
    updateAuthUI();
    showPage('about');
}

function updateAuthUI() {
    if (currentUser) {
        authBtn.textContent = `Sign out (${currentUser.login})`;
        authBtn.style.background = "var(--muted)";
        composeBox.style.display = '';
    } else {
        authBtn.textContent = 'Sign in with GitHub';
        authBtn.style.background = '';
        composeBox.style.display = 'none';
    }
}

askQuestionBtn.addEventListener('click', () => {
    if (!currentUser) {
        startDeviceFlow();
        return;
    }
    const hidden = composeBox.style.display === 'none';
    composeBox.style.display = hidden ? '' : 'none';
    if (hidden) textArea.focus();
});

async function loadPosts() {
    postsList.innerHTML = '<p style="color:var(--muted); text-align:center; padding:2rem">Loading posts...</p>';
    try {
        const res = await fetch('${DB}/posts?order=created_at.desc', {
            headers: supabaseHeaders(),
        });
        const posts = await res.json();

        if (!Array.isArray(posts) || posts.length === 0) {
            postsList.innerHTML = '<p style="color:var(--muted); text-align:center; padding:2rem">No posts yet. Be the first!</p>';
            return;
        }
        postsList.innerHTML = '';
        posts.forEach(p => postsList.appendChild(renderPost(p)));
    } catch (err) {
        console.error('Failed to load posts:', err);
        postsList.innerHTML = '<p style="color:var(--accent); text-align:center; padding:2rem">Failed to load posts. Check your network and try again.</p>';
    }
}

submitBtn.addEventListener('click', async () => {
    const body = textArea.value.trim();
    if (!body) return;
    if (!currentUser) {startDeviceFlow(); return; }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Posting...';

    try {
        const res = await fetch(`${DB}/posts`, {
            method: 'POST',
            headers: { ...supabaseHeaders(), 'Content-Type': 'application/json', Prefer: 'return=minimal' },
            body: JSON.stringify({
                body,
                author_username: currentUser.login,
                author_avatar_url: currentUser.avatar_url,
                github_user_id: currentUser.id,
            }),
        });

        if (!res.ok) throw new Error(`Http: ${res.status}`);
        
        textArea.value = '';
        composeBox.style.display = 'none';
        await loadPosts();
    } catch (err) {
        console.error('Failed to submit post:', err);
        alert('Failed to submit post. Check your network and try again.');
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Submit';
    }
});

async function deletePost(Id) {
    if (!confirm('Are you sure you want to delete this post?')) return;
    try {
        const res = await fetch(`${DB}/posts?id=eq.${Id}`, {
            method: 'DELETE',
            headers: supabaseHeaders(),
        });
        if (!res.ok) throw new Error(`Http: ${res.status}`);
        await loadPosts();
    } catch (err) {
        console.error('Failed to delete post:', err);
        alert('Failed to delete post. Check your network and try again.');
    }
}

function renderPost(post) {
    const card = document.createElement('article');
    card.className = 'post-card';

    const isOwner = currentUser && currentUser.id === post.github_user_id;

    const date = new Date(post.created_at).toLocaleDateString("en-US", {
        month: 'short', day: 'numeric', year: 'numeric',

    });

    card.innerHTML = `
        <div class="post-meta">
            <img class = "post-avatar" src="${escHtml(post.author_avatar_url)}" alt="${escHtml(post.author_username)}" width="32" height="32">
            <span class="post-author">@${escHtml(post.author_username)}</span>
            <span class="post-date">${date}</span>
            $isOwner ? '<button class="post-delete" data-id="${post.id}" aria-label="Delete post">X</button>' : ''}
        </div>
        <p class="post-body">${escHtml(post.body)}</p>
    `;

    if (isOwner) {
        card.querySelector('.post-delete').addEventListener('click', () => deletePost(post.id));
    }

    return card;
}

function subpabaseHeaders() {
    return {
        apikey: SUPABASE_ANON_KEY,
        Authorization: 'Bearer ${SUPABASE_ANON_KEY}',
    };
}

function escHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}