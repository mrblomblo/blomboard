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

document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') {
        const editBookmarkModal = document.getElementById('editBookmarkModal');
        if (editBookmarkModal && editBookmarkModal.style.display === 'flex') {
            closeEditBookmarkModal();
        }
        const editSearchEngineModal = document.getElementById('editSearchEngineModal');
        if (editSearchEngineModal && editSearchEngineModal.style.display === 'flex') {
            closeEditSearchEngineModal();
        }
        const settingsPopup = document.getElementById('settingsPopup');
        const backdrop = document.getElementById('backdrop');
        if (settingsPopup && settingsPopup.style.display === 'block') {
            settingsPopup.style.display = "none";
            if (backdrop) backdrop.style.display = "none";
            document.body.classList.remove('no-scroll');
        }
    }
});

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
    const input = document.querySelector('input[name="q"]');
    const list = document.getElementById('searchEnginesList');
    const orderInput = document.getElementById('search_engines_order');
    const placementButtons = document.getElementById('placementButtons');
    const resetPlacementBtn = document.getElementById('resetPlacementBtn');
    const resetGeneralBtn = document.getElementById('resetGeneralSettingsBtn');
    const favoritesOnlyCheckbox = document.getElementById('favorites_only');
    const colorSchemeSelect = document.getElementById('color_scheme');

    resetGeneralBtn.style.display = 'none';
    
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

    resetPlacementBtn.addEventListener('click', function() {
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

    function isGeneralSettingsDirty() {
        return (
            favoritesOnlyCheckbox.checked !== originalGeneralSettings.favorites_only ||
            colorSchemeSelect.value !== originalGeneralSettings.color_scheme
        );
    }

    function updateResetGeneralBtnVisibility() {
        resetGeneralBtn.style.display = isGeneralSettingsDirty() ? 'inline-block' : 'none';
    }

    favoritesOnlyCheckbox.addEventListener('change', updateResetGeneralBtnVisibility);
    colorSchemeSelect.addEventListener('change', updateResetGeneralBtnVisibility);

    resetGeneralBtn.addEventListener('click', function() {
        favoritesOnlyCheckbox.checked = originalGeneralSettings.favorites_only;
        colorSchemeSelect.value = originalGeneralSettings.color_scheme;
        updateResetGeneralBtnVisibility();
    });

    updateOrderInput();
    checkOrderChanged();
    updateResetGeneralBtnVisibility();
});

(function() {
    const searchInput = document.querySelector('.search-input');
    const suggestionsBox = document.getElementById('bookmarkSuggestions');
    let activeIndex = -1;
    let currentSuggestions = [];

    function filterBookmarks(query) {
        if (!query.trim()) return [];
        query = query.toLowerCase();
        const separators = /[\/\.,:\s]+/;
        return bookmarks
            .map((b, idx) => ({...b, _idx: idx}))
            .filter(b => {
                function matchField(field) {
                    if (!field) return false;
                    return field
                        .toLowerCase()
                        .split(separators)
                        .some(word => word.startsWith(query));
                }
                return (
                    matchField(b.name) ||
                    matchField(b.url) ||
                    matchField(b.category)
                );
            });
    }

    function renderSuggestions(suggestions) {
        if (!suggestions.length) {
            suggestionsBox.classList.remove('show');
            suggestionsBox.innerHTML = '';
            suggestionsBox.style.maxHeight = '0';
            return;
        }
        const query = searchInput.value.trim().toLowerCase();
        const separators = /[\/\.,:\s]+/;
        suggestionsBox.innerHTML = suggestions.map((b, i) => {
            const highlightedTitle = highlightMatch(b.name, query, separators);
            const urlNoProto = b.url.replace(/^[a-z]+:\/\//i, '').replace(/\/$/, '');
            const highlightedUrl = highlightMatch(urlNoProto, query, separators);
    
            let categoryPopup = '';
            if (b.category) {
                const categories = b.category.split(',').map(cat => cat.trim());
                const matchingCategories = categories.filter(cat =>
                    cat.toLowerCase().split(separators).some(word => word.startsWith(query))
                );
                if (matchingCategories.length) {
                    categoryPopup = `
                        <div class="category-popup">
                            ${matchingCategories.map(cat => highlightMatch(cat, query, separators)).join(', ')}
                        </div>
                    `;
                }
            }
    
            return `
                <a class="bookmark-suggestion-item${i === activeIndex ? ' active' : ''}" 
                    data-idx="${b._idx}" href="${escapeHtml(b.url)}" tabindex="0">
                    <img src="${b.image ? b.image : ''}" class="bookmark-suggestion-favicon" alt="">
                    <span class="bookmark-suggestion-title">${highlightedTitle}</span>
                    <span class="bookmark-suggestion-url">${highlightedUrl}</span>
                    ${categoryPopup}
                </a>
            `;
        }).join('');
        suggestionsBox.classList.add('show');
        suggestionsBox.style.maxHeight = suggestionsBox.scrollHeight + 'px';
    }

    function escapeHtml(str) {
        return (str || '').replace(/[&<>"']/g, function(m) {
            return ({
                '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
            })[m];
        });
    }

    searchInput.addEventListener('input', function(e) {
        const val = e.target.value;
        if (val.length < 2) {
            suggestionsBox.classList.remove('show');
            suggestionsBox.innerHTML = '';
            suggestionsBox.style.maxHeight = '0';
            return;
        }
        currentSuggestions = filterBookmarks(val);
        activeIndex = -1;
        renderSuggestions(currentSuggestions);
        positionSuggestionsBox();
    });

    searchInput.addEventListener('keydown', function(e) {
        if (!currentSuggestions.length) return;
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            activeIndex = (activeIndex + 1) % currentSuggestions.length;
            renderSuggestions(currentSuggestions);
            scrollActiveIntoView();
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            activeIndex = (activeIndex - 1 + currentSuggestions.length) % currentSuggestions.length;
            renderSuggestions(currentSuggestions);
            scrollActiveIntoView();
        } else if (e.key === 'Enter') {
            if (activeIndex >= 0 && currentSuggestions[activeIndex]) {
                e.preventDefault();
                window.location.href = currentSuggestions[activeIndex].url;
            }
        } else if (e.key === 'Escape') {
            suggestionsBox.classList.remove('show');
        }
    });

    suggestionsBox.addEventListener('mousedown', function(e) {
        if (e.button !== 0) {
            e.preventDefault();
            return;
        }
        const item = e.target.closest('.bookmark-suggestion-item');
        if (item && item.tagName === 'A') {
            // Let browser handle left-click navigation
        }
    });

    suggestionsBox.addEventListener('transitionend', function(e) {
        if (suggestionsBox.classList.contains('show') && e.propertyName === 'max-height') {
            suggestionsBox.style.maxHeight = suggestionsBox.scrollHeight + 'px';
        }
    });

    searchInput.addEventListener('focus', function(e) {
        const val = e.target.value;
        if (val.length < 2) {
            suggestionsBox.classList.remove('show');
            suggestionsBox.innerHTML = '';
            suggestionsBox.style.maxHeight = '0';
            return;
        }
        currentSuggestions = filterBookmarks(val);
        activeIndex = -1;
        renderSuggestions(currentSuggestions);
        positionSuggestionsBox();
    });

    function positionSuggestionsBox() {
        const rect = searchInput.getBoundingClientRect();
        suggestionsBox.style.position = 'absolute';
        suggestionsBox.style.left = rect.left + 'px';
        if (window.innerWidth > 768) {
            suggestionsBox.style.top = (rect.bottom + window.scrollY) + 'px';
        } else {
            suggestionsBox.style.top = '';
        }
        suggestionsBox.style.width = rect.width + 1 + 'px';
    }

    function scrollActiveIntoView() {
        const active = suggestionsBox.querySelector('.bookmark-suggestion-item.active');
        if (active) active.scrollIntoView({block: 'nearest'});
    }

    function highlightMatch(text, query, separators) {
        if (!text) return '';
        const lowerQuery = query.toLowerCase();
        const parts = text.split(new RegExp(`(${separators.source})`, 'g'));
        return parts.map(part => {
            if (!separators.test(part) && part.toLowerCase().startsWith(lowerQuery) && lowerQuery.length > 0) {
                return `<mark>${escapeHtml(part.substr(0, query.length))}</mark>${escapeHtml(part.substr(query.length))}`;
            } else {
                return escapeHtml(part);
            }
        }).join('');
    }
})();