function updateClock() {
    const now = new Date();

    document.getElementById('clock').textContent = now.toLocaleTimeString([], { 
        hour: '2-digit', 
        minute: '2-digit', 
        second: '2-digit', 
        hour12: false, 
        timeZone: 'Europe/Berlin' 
    });
}
updateClock();
setInterval(updateClock, 1000);

function updateDate() {
    const now = new Date();
    const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
    document.getElementById('date').textContent = now.toLocaleDateString(undefined, options);
}
updateDate();
setInterval(updateDate, 3600000);

document.getElementById('searchForm').addEventListener('submit', function (e) {
    e.preventDefault();
    const searchInput = document.querySelector('.search-input').value;
    const searchEngineUrl = document.getElementById('searchEngineSelect').value;

    if (searchInput.trim() !== '') {
        window.location.href = searchEngineUrl + encodeURIComponent(searchInput);
    }
});

function updateSearchEngine() {
    const searchEngineUrl = document.getElementById('searchEngineSelect').value;
    document.getElementById('searchForm').setAttribute('data-search-url', searchEngineUrl);
}

function toggleSettings() {
    const backdrop = document.getElementById('backdrop');
    const settingsPopup = document.getElementById('settingsPopup');
    const isVisible = settingsPopup.style.display === "block";

    if (isVisible) {
        settingsPopup.style.display = "none";
        backdrop.style.display = "none";
    } else {
        settingsPopup.style.display = "block";
        backdrop.style.display = "block";
    }
}
document.getElementById('backdrop').addEventListener('click', toggleSettings);

function editBookmark(index, name, url, category) {
    document.getElementById('edit_bookmark_index').value = index;
    document.getElementById('edit_bookmark_name').value = name;
    document.getElementById('edit_bookmark_url').value = url;
    document.getElementById('edit_bookmark_category').value = category;

    document.getElementById('editBookmarkModal').style.display = 'flex';
}

function closeEditBookmarkModal() {
    document.getElementById('editBookmarkModal').style.display = 'none';
}

function editSearchEngine(index, name, url) {
    document.getElementById('edit_search_engine_index').value = index;
    document.getElementById('edit_search_engine_name').value = name;
    document.getElementById('edit_search_engine_url').value = url;

    document.getElementById('editSearchEngineModal').style.display = 'flex';
}

function closeEditSearchEngineModal() {
    document.getElementById('editSearchEngineModal').style.display = 'none';
}

updateSearchEngine();