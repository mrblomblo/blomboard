function updateClock() {
    const now = new Date();

    document.getElementById('clock').textContent = now.toLocaleTimeString([], { 
        hour: '2-digit', 
        minute: '2-digit', 
        second: '2-digit', 
        hour12: false, 
        timeZone: 'Europe/Berlin' // Adjust the timezone as needed!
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

function toggleSearchDropdown() {
    const dropdown = document.getElementById('searchDropdown');
    dropdown.classList.toggle('show');
    function handler(e) {
        if (!dropdown.contains(e.target) && !e.target.classList.contains('search-dropdown-toggle')) {
            dropdown.classList.remove('show');
            document.removeEventListener('click', handler);
        }
    }
    if (dropdown.classList.contains('show')) {
        document.addEventListener('click', handler);
    }
}

function searchWithEngine(engineUrl) {
    const query = document.querySelector('input[name="q"]').value;
    if (!query) return;
    window.location.href = engineUrl + encodeURIComponent(query);
    document.getElementById('searchDropdown').style.display = 'none';
}

function handleSearchSubmit(event) {
    const engineUrl = document.getElementById('searchEngineUrl').value;
    const query = document.querySelector('input[name="q"]').value;
    if (engineUrl && query) {
        window.location.href = engineUrl + encodeURIComponent(query);
        document.getElementById('searchEngineUrl').value = '';
        event.preventDefault();
        return false;
    }
    else if (query) {
        window.location.href = currentSearchURL + encodeURIComponent(query);
        event.preventDefault();
        return false;
    }
    event.preventDefault();
    return false;
}

function updateSearchEngine() {
    const searchEngineUrl = document.getElementById('searchEngineUrl').value;
    document.getElementById('searchForm').setAttribute('data-search-url', searchEngineUrl);
}
updateSearchEngine();

function toggleSettings() {
    const backdrop = document.getElementById('backdrop');
    const settingsPopup = document.getElementById('settingsPopup');
    const body = document.body;
    const isVisible = settingsPopup.style.display === "block";

    if (isVisible) {
        settingsPopup.style.display = "none";
        backdrop.style.display = "none";
        body.classList.remove('no-scroll');
    } else {
        settingsPopup.style.display = "block";
        backdrop.style.display = "block";
        body.classList.add('no-scroll');
    }
}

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

function updateSearchButtons() {
    const input = document.querySelector('input[name="q"]');
    const searchBtn = document.querySelector('.search-button');
    const dropdownBtn = document.querySelector('.search-dropdown-toggle');
    const isEmpty = !input.value.trim();

    searchBtn.disabled = isEmpty;
    dropdownBtn.disabled = isEmpty;

    if (isEmpty) {
        searchBtn.classList.add('disabled');
        dropdownBtn.classList.add('disabled');
    } else {
        searchBtn.classList.remove('disabled');
        dropdownBtn.classList.remove('disabled');
    }
}

document.addEventListener('DOMContentLoaded', function() {
    const list = document.getElementById('searchEnginesList');
    const orderInput = document.getElementById('search_engines_order');
    const placementButtons = document.getElementById('placementButtons');
    const resetBtn = document.getElementById('resetPlacementBtn');
    const input = document.querySelector('input[name="q"]');
    
    input.addEventListener('input', updateSearchButtons);
    updateSearchButtons();

    function getCurrentOrder() {
        return Array.from(list.querySelectorAll('.search-engine-item')).map(
            item => item.querySelector('span:nth-child(2)').textContent.trim()
        );
    }

    function updateOrderInput() {
        const order = [];
        list.querySelectorAll('.search-engine-item').forEach(item => {
            order.push(Number(item.getAttribute('data-index')));
        });
        orderInput.value = JSON.stringify(order);
    }

    function checkOrderChanged() {
        const current = getCurrentOrder();
        const changed = current.length !== originalOrder.length ||
            current.some((name, i) => name !== originalOrder[i]);
        placementButtons.style.display = changed ? 'block' : 'none';
    }

    let draggedItem = null;
    let dragAllowed = false;
    
    list.addEventListener('mousedown', function(e) {
        if (e.target.classList.contains('drag-handle')) {
            dragAllowed = true;
        }
    });
    
    list.addEventListener('mouseup', function(e) {
        dragAllowed = false;
    });
    
    list.addEventListener('dragstart', function(e) {
        if (e.target.classList.contains('search-engine-item') && dragAllowed) {
            draggedItem = e.target;
            e.dataTransfer.effectAllowed = 'move';
        } else {
            e.preventDefault();
        }
    });

    list.addEventListener('dragover', function(e) {
        e.preventDefault();
        const target = e.target.closest('.search-engine-item');
        if (target && target !== draggedItem) {
            const rect = target.getBoundingClientRect();
            const next = (e.clientY - rect.top) > (rect.height / 2);
            list.insertBefore(draggedItem, next ? target.nextSibling : target);
        }
    });

    list.addEventListener('drop', function(e) {
        e.preventDefault();
        updateOrderInput();
        checkOrderChanged();
    });
    
    list.addEventListener('dragend', function(e) {
        updateOrderInput();
        checkOrderChanged();
    });

    resetBtn.addEventListener('click', function() {
        const items = Array.from(list.querySelectorAll('.search-engine-item'));
        items.sort((a, b) => {
            const nameA = a.querySelector('span:nth-child(2)').textContent.trim();
            const nameB = b.querySelector('span:nth-child(2)').textContent.trim();
            return originalOrder.indexOf(nameA) - originalOrder.indexOf(nameB);
        });
        items.forEach(item => list.appendChild(item));
        updateOrderInput();
        checkOrderChanged();
    });

    updateOrderInput();
    checkOrderChanged();
});