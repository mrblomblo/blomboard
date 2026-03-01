function getTimezone() {
    if (typeof userTimezone === 'string' && userTimezone.length > 0) {
        return userTimezone;
    }
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch (e) {
        return undefined;
    }
}

function updateClock() {
    const tz = getTimezone();
    const options = {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
    };
    if (tz) options.timeZone = tz;
    document.getElementById('clock').textContent = new Date().toLocaleTimeString([], options);
}

function updateDate() {
    const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
    document.getElementById('date').textContent = new Date().toLocaleDateString(undefined, options);
}

updateClock();
updateDate();
setInterval(updateClock, 1000);
setInterval(updateDate, 3600000); // Update date every hour

document.querySelector('.search-button').addEventListener('mousedown', function (e) {
    if (e.button === 1) {
        const query = document.querySelector('input[name="q"]').value.trim();
        if (query) {
            e.preventDefault();
            window.open(currentSearchURL + encodeURIComponent(query), '_blank');
        }
    }
});

document.getElementById('searchDropdown').addEventListener('mousedown', function (e) {
    if (e.target.classList.contains('search-dropdown-item') && e.button === 1) {
        e.preventDefault();
        const engineUrl = e.target.getAttribute('onclick').match(/'(.*?)'/)[1];
        const query = document.querySelector('input[name="q"]').value.trim();
        if (query) {
            window.open(engineUrl + encodeURIComponent(query), '_blank');
        }
    }
});

function toggleSearchDropdown() {
    const dropdown = document.getElementById('searchDropdown');
    dropdown.classList.toggle('show');

    function handleOutsideClick(e) {
        if (!dropdown.contains(e.target) && !e.target.classList.contains('search-dropdown-toggle')) {
            dropdown.classList.remove('show');
            document.removeEventListener('click', handleOutsideClick);
        }
    }

    if (dropdown.classList.contains('show')) {
        document.addEventListener('click', handleOutsideClick);
    }
}

function searchWithEngine(engineUrl) {
    const query = document.querySelector('input[name="q"]').value.trim();
    if (!query) return;

    window.location.href = engineUrl + encodeURIComponent(query);
    document.getElementById('searchDropdown').style.display = 'none';
}

function handleSearchSubmit(event) {
    event.preventDefault();

    const engineUrl = document.getElementById('searchEngineUrl').value;
    const query = document.querySelector('input[name="q"]').value.trim();

    if (!query) return false;

    const isIpAddress = /^(\d{1,3}\.){3}\d{1,3}(:\d+)?$/i.test(query);
    const isUrl = (
        /^https?:\/\//i.test(query) ||
        /^www\./i.test(query) ||
        (/\.[a-z]{2,}$/i.test(query) && !query.includes(' ')) ||
        isIpAddress
    );

    if (isUrl) {
        let finalUrl;
        if (isIpAddress) {
            finalUrl = 'http://' + query;
        } else {
            const url = query.startsWith('www.') ? 'https://' + query : query;
            finalUrl = /^https?:\/\//i.test(url) ? url : 'https://' + url;
        }
        window.location.href = finalUrl;
    } else {
        window.location.href = (engineUrl || currentSearchURL) + encodeURIComponent(query);
    }

    return false;
}

function updateSearchEngine() {
    const searchEngineUrl = document.getElementById('searchEngineUrl').value;
    document.getElementById('searchForm').setAttribute('data-search-url', searchEngineUrl);
}

function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
        modal.style.display = 'none';
    }
}

function closeEditBookmarkModal() {
    closeModal('editBookmarkModal');
}

function closeEditSearchEngineModal() {
    closeModal('editSearchEngineModal');
}

function toggleSettings() {
    const backdrop = document.getElementById('backdrop');
    const settingsPopup = document.getElementById('settingsPopup');
    const body = document.body;
    const isVisible = settingsPopup.style.display === "block";

    settingsPopup.style.display = isVisible ? "none" : "block";
    backdrop.style.display = isVisible ? "none" : "block";

    if (isVisible) {
        body.classList.remove('no-scroll');
    } else {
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

function editSearchEngine(index, name, url) {
    document.getElementById('edit_search_engine_index').value = index;
    document.getElementById('edit_search_engine_name').value = name;
    document.getElementById('edit_search_engine_url').value = url;
    document.getElementById('editSearchEngineModal').style.display = 'flex';
}

function updateSearchButtons() {
    const input = document.querySelector('input[name="q"]');
    const searchBtn = document.querySelector('.search-button');
    const dropdownBtn = document.querySelector('.search-dropdown-toggle');
    const isEmpty = !input.value.trim();

    searchBtn.disabled = isEmpty;
    dropdownBtn.disabled = isEmpty;

    searchBtn.classList.toggle('disabled', isEmpty);
    dropdownBtn.classList.toggle('disabled', isEmpty);
}

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        const modals = [
            { id: 'editBookmarkModal', closeFunc: closeEditBookmarkModal },
            { id: 'editSearchEngineModal', closeFunc: closeEditSearchEngineModal }
        ];

        for (const modal of modals) {
            const element = document.getElementById(modal.id);
            if (element && element.style.display === 'flex') {
                modal.closeFunc();
                return;
            }
        }

        const settingsPopup = document.getElementById('settingsPopup');
        if (settingsPopup && settingsPopup.style.display === 'block') {
            toggleSettings();
        }
    }
});

document.addEventListener('DOMContentLoaded', () => {
    const input = document.querySelector('input[name="q"]');
    const list = document.getElementById('searchEnginesList');
    const orderInput = document.getElementById('search_engines_order');
    const placementButtons = document.getElementById('placementButtons');
    const resetPlacementBtn = document.getElementById('resetPlacementBtn');
    const enableBookmarksCheckbox = document.getElementById('enable_bookmarks');
    const resetGeneralBtn = document.getElementById('resetGeneralSettingsBtn');
    const favoritesOnlyCheckbox = document.getElementById('favorites_only');
    const colorSchemeSelect = document.getElementById('color_scheme');

    resetGeneralBtn.style.display = 'none';

    input.addEventListener('input', updateSearchButtons);
    updateSearchButtons();
    updateSearchEngine();

    function getCurrentOrder() {
        return Array.from(list.querySelectorAll('.search-engine-item')).map(
            item => item.querySelector('span:nth-child(2)').textContent.trim()
        );
    }

    function updateOrderInput() {
        const order = Array.from(list.querySelectorAll('.search-engine-item'))
            .map(item => Number(item.getAttribute('data-index')));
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

    list.addEventListener('mousedown', (e) => {
        dragAllowed = e.target.classList.contains('drag-handle');
    });

    list.addEventListener('mouseup', () => {
        dragAllowed = false;
    });

    list.addEventListener('dragstart', (e) => {
        if (e.target.classList.contains('search-engine-item') && dragAllowed) {
            draggedItem = e.target;
            e.dataTransfer.effectAllowed = 'move';
        } else {
            e.preventDefault();
        }
    });

    list.addEventListener('dragover', (e) => {
        e.preventDefault();
        const target = e.target.closest('.search-engine-item');
        if (target && target !== draggedItem) {
            const rect = target.getBoundingClientRect();
            const next = (e.clientY - rect.top) > (rect.height / 2);
            list.insertBefore(draggedItem, next ? target.nextSibling : target);
        }
    });

    list.addEventListener('drop', (e) => {
        e.preventDefault();
        updateOrderInput();
        checkOrderChanged();
    });

    list.addEventListener('dragend', () => {
        updateOrderInput();
        checkOrderChanged();
    });

    resetPlacementBtn.addEventListener('click', () => {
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
            enableBookmarksCheckbox.checked !== originalGeneralSettings.enable_bookmarks ||
            colorSchemeSelect.value !== originalGeneralSettings.color_scheme
        );
    }

    function updateResetGeneralBtnVisibility() {
        resetGeneralBtn.style.display = isGeneralSettingsDirty() ? 'inline-block' : 'none';
    }

    favoritesOnlyCheckbox.addEventListener('change', updateResetGeneralBtnVisibility);
    enableBookmarksCheckbox.addEventListener('change', updateResetGeneralBtnVisibility);
    colorSchemeSelect.addEventListener('change', updateResetGeneralBtnVisibility);

    resetGeneralBtn.addEventListener('click', () => {
        favoritesOnlyCheckbox.checked = originalGeneralSettings.favorites_only;
        enableBookmarksCheckbox.checked = originalGeneralSettings.enable_bookmarks;
        colorSchemeSelect.value = originalGeneralSettings.color_scheme;
        updateResetGeneralBtnVisibility();
    });

    updateOrderInput();
    checkOrderChanged();
    updateResetGeneralBtnVisibility();
});

(function () {
    const searchInput = document.querySelector('.search-input');
    const suggestionsBox = document.getElementById('bookmarkSuggestions');
    let activeIndex = -1;
    let currentSuggestions = [];

    function filterBookmarks(query) {
        if (!query.trim()) return [];

        query = query.toLowerCase();
        const separators = /[\/\.,:\s\-]+/

        return bookmarks
            .map((b, idx) => ({ ...b, _idx: idx }))
            .filter(b => {
                const matchField = (field) => {
                    if (!field) return false;
                    return field
                        .toLowerCase()
                        .split(separators)
                        .some(word => word.startsWith(query));
                };

                return matchField(b.name) || matchField(b.url) || matchField(b.category);
            });
    }

    function escapeHtml(str) {
        return (str || '').replace(/[&<>"']/g, (m) => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[m]);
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

    function renderSuggestions(suggestions) {
        if (!suggestions.length) {
            suggestionsBox.classList.remove('show');
            suggestionsBox.innerHTML = '';
            return;
        }

        const query = searchInput.value.trim().toLowerCase();
        const separators = /[\/\.,:\s\-]+/;

        suggestionsBox.innerHTML = suggestions.map((b, i) => {
            const highlightedTitle = highlightMatch(b.name, query, separators);
            const urlNoProto = b.url.replace(/^[a-z]+:\/\//i, '').replace(/\/$/, '');
            const highlightedUrl = highlightMatch(urlNoProto, query, separators);
            const isFavorite = b.category && b.category.split(',').map(cat => cat.trim()).includes('Favorites');
            const favoriteTitle = isFavorite ? 'Remove from Favorites' : 'Add to Favorites';
            const favoriteIcon = isFavorite ? '★' : '☆';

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
                <div class="bookmark-suggestion-item-wrapper">
                    <a class="bookmark-suggestion-item${i === activeIndex ? ' active' : ''}" 
                       data-idx="${b._idx}" href="${escapeHtml(b.url)}" tabindex="0">
                        <span class="bookmark-suggestion-favicon-wrapper" style="position:relative;display:inline-block;">
                            <img src="${b.image || ''}" class="bookmark-suggestion-favicon" alt="">
                            <button type="button" class="favorite-bookmark-suggestion"
                                data-idx="${b._idx}"
                                title="${favoriteTitle}"
                                style="position:absolute;top:0;left:0;width:100%;height:100%;background:none;border:none;font-size:1.2em;line-height:1;cursor:pointer;z-index:2;">
                                ${favoriteIcon}
                            </button>
                        </span>
                        <span class="bookmark-suggestion-title">${highlightedTitle}</span>
                        <span class="bookmark-suggestion-url">${highlightedUrl}</span>
                        ${categoryPopup}
                    </a>
                </div>
            `;
        }).join('');

        suggestionsBox.classList.add('show');

        suggestionsBox.querySelectorAll('.favorite-bookmark-suggestion').forEach(btn => {
            btn.addEventListener('click', function (e) {
                e.preventDefault();
                e.stopPropagation();
                const idx = this.getAttribute('data-idx');
                const form = document.createElement('form');
                form.method = 'POST';
                form.style.display = 'none';
                form.innerHTML = `
                    <input type="hidden" name="bookmark_index" value="${idx}">
                    <input type="hidden" name="favorite_bookmark" value="1">
                    <input type="hidden" name="scrollPosition" value="${window.scrollY}">
                `;
                document.body.appendChild(form);
                form.submit();
            });
        });
    }

    function positionSuggestionsBox() {
        const rect = searchInput.getBoundingClientRect();
        suggestionsBox.style.position = 'absolute';
        suggestionsBox.style.left = rect.left + 'px';
        suggestionsBox.style.width = rect.width + 1 + 'px';

        if (window.innerWidth > 768) {
            suggestionsBox.style.top = (rect.bottom + window.scrollY) + 'px';
        } else {
            suggestionsBox.style.top = '';
        }
    }

    function scrollActiveIntoView() {
        const active = suggestionsBox.querySelector('.bookmark-suggestion-item.active');
        if (active) active.scrollIntoView({ block: 'nearest' });
    }

    function hideSuggestions() {
        suggestionsBox.classList.remove('show');
        suggestionsBox.innerHTML = '';
    }

    searchInput.addEventListener('input', (e) => {
        const val = e.target.value;
        if (val.length < 2) {
            hideSuggestions();
            return;
        }

        currentSuggestions = filterBookmarks(val);
        activeIndex = -1;
        renderSuggestions(currentSuggestions);
        positionSuggestionsBox();
    });

    searchInput.addEventListener('keydown', (e) => {
        if (!currentSuggestions.length) return;

        let shouldUpdateActive = false;

        switch (e.key) {
            case 'ArrowDown':
                e.preventDefault();
                activeIndex = (activeIndex + 1) % currentSuggestions.length;
                shouldUpdateActive = true;
                break;

            case 'ArrowUp':
                e.preventDefault();
                activeIndex = (activeIndex - 1 + currentSuggestions.length) % currentSuggestions.length;
                shouldUpdateActive = true;
                break;

            case 'Enter':
                if (activeIndex >= 0 && currentSuggestions[activeIndex]) {
                    e.preventDefault();
                    window.location.href = currentSuggestions[activeIndex].url;
                }
                break;

            case 'Escape':
                hideSuggestions();
                break;
        }

        if (shouldUpdateActive) {
            suggestionsBox.querySelectorAll('.bookmark-suggestion-item').forEach((el, idx) => {
                el.classList.toggle('active', idx === activeIndex);
            });
            scrollActiveIntoView();
        }
    });

    searchInput.addEventListener('focus', (e) => {
        const val = e.target.value;
        if (val.length < 2) {
            hideSuggestions();
            return;
        }

        currentSuggestions = filterBookmarks(val);
        activeIndex = -1;
        renderSuggestions(currentSuggestions);
        positionSuggestionsBox();
    });

    suggestionsBox.addEventListener('mousedown', (e) => {
        if (e.button !== 0) {
            e.preventDefault();
        }
    });
})();

document.querySelectorAll('.form').forEach(form => {
    form.addEventListener('submit', function () {
        localStorage.setItem('scrollPosition', window.scrollY);
    });
});

document.addEventListener('DOMContentLoaded', function () {
    const scrollY = localStorage.getItem('scrollPosition');
    if (scrollY !== null) {
        function tryScroll() {
            if (document.body.scrollHeight > parseInt(scrollY, 10) + window.innerHeight) {
                window.scrollTo(0, parseInt(scrollY, 10));
                localStorage.removeItem('scrollPosition');
            } else {
                requestAnimationFrame(tryScroll);
            }
        }
        tryScroll();
    }
});

document.addEventListener('keydown', (event) => {
    const activeEl = document.activeElement;
    const searchInput = document.getElementById('searchInput');

    const isInputFocused = activeEl && (
        activeEl.tagName === 'INPUT' ||
        activeEl.tagName === 'TEXTAREA' ||
        activeEl.isContentEditable
    );

    const popupIDs = ['editBookmarkModal', 'editSearchEngineModal', 'backdrop', 'settingsPopup'];
    const isPopupVisible = popupIDs.some(id => {
        const el = document.getElementById(id);
        return el && el.offsetParent !== null;
    });

    if (!isInputFocused && !isPopupVisible) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        if (searchInput) {
            searchInput.focus();
        }
    }
});
