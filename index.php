<?php
session_start();

define('DEMO_MODE', false); // Set to true to enable demo mode. DISABLE FOR PRODUCTION USE.
define('DATA_DIR', __DIR__ . '/data/');
define('UPLOAD_DIR', __DIR__ . '/uploads/');

error_reporting(E_ALL);
ini_set('display_errors', 1);

if (!isset($_SESSION['bookmarks'])) {
    $bookmarksFile = DEMO_MODE ? dataPath('demo_bookmarks.json') : dataPath('bookmarks.json');
    if (file_exists($bookmarksFile)) {
        $_SESSION['bookmarks'] = json_decode(file_get_contents($bookmarksFile), true) ?: [];
        foreach ($_SESSION['bookmarks'] as &$bookmark) {
            if (!isset($bookmark['image'])) {
                $domain = parse_url($bookmark['url'], PHP_URL_HOST);
                $bookmark['image'] = 'https://icons.duckduckgo.com/ip3/' . urlencode($domain) . '.ico';
            }
        }
        unset($bookmark);
    } else {
        $_SESSION['bookmarks'] = [];
    }
}

if (!isset($_SESSION['search_engines'])) {
    $searchEnginesFile = DEMO_MODE ? dataPath('demo_search_engines.json') : dataPath('search_engines.json');
    if (file_exists($searchEnginesFile)) {
        $_SESSION['search_engines'] = json_decode(file_get_contents($searchEnginesFile), true) ?? [];
    } else {
        $_SESSION['search_engines'] = [
            [
                "name" => "DuckDuckGo",
                "url" => "https://duckduckgo.com/?q="
            ]
        ];
    }
}

if (
    !isset($_SESSION['favorites_only']) ||
    !isset($_SESSION['enable_bookmarks']) ||
    !isset($_SESSION['color_scheme']) ||
    !isset($_SESSION['timezone']) ||
    !isset($_SESSION['hidden_categories']) ||
    !isset($_SESSION['default_search_engine_loaded'])
) {
    $generalSettingsFile = DEMO_MODE ? dataPath('demo_general_settings.json') : dataPath('general_settings.json');
    if (file_exists($generalSettingsFile)) {
        $settings = json_decode(file_get_contents($generalSettingsFile), true);
        $_SESSION['favorites_only'] = !empty($settings['favorites_only']);
        $_SESSION['enable_bookmarks'] = !empty($settings['enable_bookmarks']);
        if (isset($settings['color_scheme'])) {
            $_SESSION['color_scheme'] = $settings['color_scheme'];
        }
        if (isset($settings['timezone'])) {
            $_SESSION['timezone'] = $settings['timezone'];
        }
        if (isset($settings['hidden_categories'])) {
            $_SESSION['hidden_categories'] = $settings['hidden_categories'];
        }
        if (isset($settings['default_search_engine'])) {
            $_SESSION['default_search_engine'] = $settings['default_search_engine'];
        }
        $_SESSION['default_search_engine_loaded'] = true;
    }
}

$_SESSION['bookmarks'] = $_SESSION['bookmarks'] ?? [];
$_SESSION['search_engines'] = $_SESSION['search_engines'] ?? [];
$_SESSION['favorites_only'] = $_SESSION['favorites_only'] ?? false;
$_SESSION['color_scheme'] = $_SESSION['color_scheme'] ?? 'auto';
$_SESSION['enable_bookmarks'] = $_SESSION['enable_bookmarks'] ?? false;
$_SESSION['timezone'] = $_SESSION['timezone'] ?? '';
$_SESSION['hidden_categories'] = $_SESSION['hidden_categories'] ?? [];

if (
    !isset($_SESSION['enable_autocomplete']) ||
    !isset($_SESSION['ollama_autocomplete_streaming']) ||
    !isset($_SESSION['ollama_autocomplete_endpoint']) ||
    !isset($_SESSION['ollama_autocomplete_model']) ||
    !isset($_SESSION['ollama_autocomplete_system_prompt'])
) {
    $autocompleteSettingsFile = DEMO_MODE ? dataPath('demo_autocomplete_settings.json') : dataPath('autocomplete_settings.json');
    if (file_exists($autocompleteSettingsFile)) {
        $settings = json_decode(file_get_contents($autocompleteSettingsFile), true);
        $_SESSION['enable_autocomplete'] = !empty($settings['enable_autocomplete']);
        $_SESSION['ollama_autocomplete_streaming'] = !empty($settings['ollama_autocomplete_streaming']);
        if (isset($settings['ollama_autocomplete_endpoint'])) {
            $_SESSION['ollama_autocomplete_endpoint'] = $settings['ollama_autocomplete_endpoint'];
        }
        if (isset($settings['ollama_autocomplete_model'])) {
            $_SESSION['ollama_autocomplete_model'] = $settings['ollama_autocomplete_model'];
        }
        if (isset($settings['ollama_autocomplete_system_prompt'])) {
            $_SESSION['ollama_autocomplete_system_prompt'] = $settings['ollama_autocomplete_system_prompt'];
        }
    }
}

$_SESSION['enable_autocomplete'] = $_SESSION['enable_autocomplete'] ?? false;
$_SESSION['ollama_autocomplete_streaming'] = $_SESSION['ollama_autocomplete_streaming'] ?? false;
$_SESSION['ollama_autocomplete_endpoint'] = $_SESSION['ollama_autocomplete_endpoint'] ?? 'http://localhost:11434';
$_SESSION['ollama_autocomplete_model'] = $_SESSION['ollama_autocomplete_model'] ?? 'llama3.2';
$_SESSION['ollama_autocomplete_system_prompt'] = $_SESSION['ollama_autocomplete_system_prompt'] ?? '/no_think You are a search suggestion assistant. Given a partial user query, return the most likely and relevant completion to follow it. Only reply with the completion text to append to the existing query. No explanations, formatting, or quotation marks. Do not answer questions or queries, only return the most likely and relevant completion to follow it. Keep suggestions concise, natural, and contextually appropriate. If the input is a mathematical expression ending in \'= \', respond only with the correct numerical solution.';

function dataPath($filename) {
    return DATA_DIR . $filename;
}

function getAppropriateFile($normalFile, $demoFile) {
    return DEMO_MODE ? dataPath($demoFile) : dataPath($normalFile);
}

function saveJsonData($file, $data) {
    if (DEMO_MODE) {
        return true; // Don't save in demo mode
    }

    ensureDirectoryExists(dirname($file));
    
    $result = file_put_contents(
        $file,
        json_encode($data, JSON_PRETTY_PRINT)
    );

    return $result !== false;
}

function ensureDirectoryExists($dir) {
    if (!is_dir($dir)) {
        return mkdir($dir, 0755, true);
    }
    return true;
}

function downloadAndSaveFavicon($url) {
    if (DEMO_MODE) {
        return null;
    }
    
    $domain = parse_url($url, PHP_URL_HOST);
    $faviconUrl = 'https://icons.duckduckgo.com/ip3/' . urlencode($domain) . '.ico';

    $tmpFile = tempnam(sys_get_temp_dir(), 'fav');
    $faviconData = @file_get_contents($faviconUrl);
    
    if ($faviconData === false) {
        @unlink($tmpFile);
        return null;
    }
    
    file_put_contents($tmpFile, $faviconData);

    $mimeType = mime_content_type($tmpFile);
    ensureDirectoryExists(UPLOAD_DIR);
    
    $filename = uniqid() . '_' . $domain . '.ico';
    $targetFile = UPLOAD_DIR . $filename;

    if ($mimeType === 'image/x-icon' || strtolower(pathinfo($faviconUrl, PATHINFO_EXTENSION)) === 'ico') {
        rename($tmpFile, $targetFile);
        return 'uploads/' . $filename;
    }

    $fileArray = [
        'name' => $domain . '.ico',
        'type' => $mimeType,
        'tmp_name' => $tmpFile,
        'error' => UPLOAD_ERR_OK,
        'size' => filesize($tmpFile)
    ];
    $_FILES['bookmark_image'] = $fileArray;

    $localPath = handleImageUpload('bookmark_image');

    @unlink($tmpFile);
    unset($_FILES['bookmark_image']);

    return $localPath;
}

function handleImageUpload($fieldName) {
    if (DEMO_MODE || !isset($_FILES[$fieldName]) || $_FILES[$fieldName]['error'] !== UPLOAD_ERR_OK) {
        return null;
    }
    
    $file = $_FILES[$fieldName];
    ensureDirectoryExists(UPLOAD_DIR);
    
    $filename = uniqid() . '_' . basename($file['name']);
    $targetFile = UPLOAD_DIR . $filename;
    $mimeType = mime_content_type($file['tmp_name']);

    if ($mimeType === 'image/svg+xml') {
        $svgContent = file_get_contents($file['tmp_name']);
        if (stripos($svgContent, '<script') !== false) {
            return null; // Security check
        }
        $sanitized = preg_replace('/on\w+="[^"]*"/', '', $svgContent);
        file_put_contents($targetFile, $sanitized);
        return 'uploads/' . $filename;
    } 
    
    list($width, $height, $type) = getimagesize($file['tmp_name']);
    $size = min($width, $height);

    $imageData = file_get_contents($file['tmp_name']);
    $image = imagecreatefromstring($imageData);
    if ($image === false) {
        return null;
    }
    
    $cropped = imagecrop($image, [
        'x' => ($width - $size)/2, 
        'y' => ($height - $size)/2, 
        'width' => $size, 
        'height' => $size
    ]);

    if (in_array($mimeType, ['image/png', 'image/gif', 'image/x-icon', 'image/vnd.microsoft.icon'])) {
        imagesavealpha($cropped, true);
        $transparent = imagecolorallocatealpha($cropped, 0, 0, 0, 127);
        imagefill($cropped, 0, 0, $transparent);
        imagepng($cropped, $targetFile);
    } else {
        imagejpeg($cropped, $targetFile, 90);
    }

    imagedestroy($image);
    imagedestroy($cropped);
    return 'uploads/' . $filename;
}

function cleanupUploads() {
    if (DEMO_MODE) {
        return;
    }
    
    $referenced = [];

    foreach (glob(DATA_DIR . '*.json') as $jsonFile) {
        $json = json_decode(file_get_contents($jsonFile), true);
        if (is_array($json)) {
            array_walk_recursive($json, function ($value) use (&$referenced) {
                if (is_string($value) && strpos($value, 'uploads/') === 0) {
                    $referenced[] = basename($value);
                }
            });
        }
    }

    foreach (glob(UPLOAD_DIR . '*') as $file) {
        if (is_file($file) && !in_array(basename($file), $referenced)) {
            @unlink($file);
        }
    }
}

// Only load demo files if session variable is not set at all
if (!isset($_SESSION['default_search_engine']) && !empty($_SESSION['search_engines'])) {
    $_SESSION['default_search_engine'] = $_SESSION['search_engines'][0]['name'];
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (isset($_POST['add_bookmark'])) {
        $imagePath = downloadAndSaveFavicon($_POST['bookmark_url']);
        if (!$imagePath) {
            $domain = parse_url($_POST['bookmark_url'], PHP_URL_HOST);
            $imagePath = 'https://icons.duckduckgo.com/ip3/' . urlencode($domain) . '.ico';
        }

        $newBookmark = [
            "name" => $_POST['bookmark_name'],
            "url" => $_POST['bookmark_url'],
            "category" => $_POST['bookmark_category'],
            "image" => $imagePath
        ];

        $_SESSION['bookmarks'][] = $newBookmark;
        saveJsonData(dataPath('bookmarks.json'), $_SESSION['bookmarks']);
        cleanupUploads();
    }
    
    elseif (isset($_POST['edit_bookmark'])) {
        $index = $_POST['bookmark_index'];
        if (isset($_SESSION['bookmarks'][$index])) {
            if (!empty($_POST['reset_bookmark_image'])) {
                $imagePath = downloadAndSaveFavicon($_POST['bookmark_url']);
                
                if (!$imagePath) {
                    $domain = parse_url($_POST['bookmark_url'], PHP_URL_HOST);
                    $imagePath = 'https://icons.duckduckgo.com/ip3/' . urlencode($domain) . '.ico';
                }
            } else {
                $imagePath = handleImageUpload('bookmark_image');
                if (!$imagePath) {
                    $imagePath = $_SESSION['bookmarks'][$index]['image'] ?? (
                        downloadAndSaveFavicon($_POST['bookmark_url']) ?: 
                        'https://icons.duckduckgo.com/ip3/' . urlencode(parse_url($_POST['bookmark_url'], PHP_URL_HOST)) . '.ico'
                    );
                }
            }
    
            $_SESSION['bookmarks'][$index] = [
                "name" => $_POST['bookmark_name'],
                "url" => $_POST['bookmark_url'],
                "category" => $_POST['bookmark_category'],
                "image" => $imagePath
            ];
    
            saveJsonData(dataPath('bookmarks.json'), $_SESSION['bookmarks']);
            cleanupUploads();
        }
    }

    elseif (isset($_POST['favorite_bookmark'])) {
        $index = (int)$_POST['bookmark_index'];
        if (isset($_SESSION['bookmarks'][$index])) {
            $cats = array_map('trim', explode(',', $_SESSION['bookmarks'][$index]['category']));
            if (in_array('Favorites', $cats)) {
                $cats = array_filter($cats, fn($c) => strcasecmp($c, 'Favorites') !== 0 && $c !== '');
            } else {
                $cats = array_filter($cats, fn($c) => $c !== '');
                array_unshift($cats, 'Favorites');
            }
            $_SESSION['bookmarks'][$index]['category'] = implode(', ', $cats);
    
            saveJsonData(dataPath('bookmarks.json'), $_SESSION['bookmarks']);
        }
    }
    
    elseif (isset($_POST['add_search_engine'])) {
        $newSearchEngine = [
            "name" => $_POST['search_engine_name'],
            "url" => $_POST['search_engine_url']
        ];
        $_SESSION['search_engines'][] = $newSearchEngine;
        
        saveJsonData(dataPath('search_engines.json'), $_SESSION['search_engines']);
    }
    
    elseif (isset($_POST['edit_search_engine'])) {
        $index = $_POST['search_engine_index'];
        if (isset($_SESSION['search_engines'][$index])) {
            $oldName = $_SESSION['search_engines'][$index]['name'];
            
            $_SESSION['search_engines'][$index] = [
                "name" => $_POST['search_engine_name'],
                "url" => $_POST['search_engine_url']
            ];
            
            if ($_SESSION['default_search_engine'] === $oldName) {
                $_SESSION['default_search_engine'] = $_POST['search_engine_name'];
            }
            
            saveJsonData(dataPath('search_engines.json'), $_SESSION['search_engines']);
        }
    }
    
    elseif (isset($_POST['delete_bookmark'])) {
        $index = $_POST['bookmark_index'];
        if (isset($_SESSION['bookmarks'][$index])) {
            array_splice($_SESSION['bookmarks'], $index, 1);
            saveJsonData(dataPath('bookmarks.json'), $_SESSION['bookmarks']);
            cleanupUploads();
        }
    }

    elseif (isset($_POST['set_default_search'])) {
        $_SESSION['default_search_engine'] = $_POST['set_default_search'];

        if (!DEMO_MODE) {
            $settingsFile = dataPath('general_settings.json');
            $settings = [];
            if (file_exists($settingsFile)) {
                $settings = json_decode(file_get_contents($settingsFile), true) ?: [];
            }
            $settings['default_search_engine'] = $_SESSION['default_search_engine'];
            saveJsonData($settingsFile, $settings);
        }
    }
    
    elseif (isset($_POST['delete_search_engine'])) {
        $index = (int)$_POST['delete_search_engine'];
        if (isset($_SESSION['search_engines'][$index]) && count($_SESSION['search_engines']) > 1) {
            if ($_SESSION['default_search_engine'] === $_SESSION['search_engines'][$index]['name']) {
                $_SESSION['default_search_engine'] = $_SESSION['search_engines'][0]['name'];
            }
            
            array_splice($_SESSION['search_engines'], $index, 1);
            saveJsonData(dataPath('search_engines.json'), $_SESSION['search_engines']);
        }
    }

    elseif (isset($_POST['apply_search_engines_order']) && isset($_POST['search_engines_order'])) {
        $order = json_decode($_POST['search_engines_order'], true);
        if (is_array($order)) {
            $newOrder = [];
            foreach ($order as $idx) {
                if (isset($_SESSION['search_engines'][$idx])) {
                    $newOrder[] = $_SESSION['search_engines'][$idx];
                }
            }
            if (count($newOrder) === count($_SESSION['search_engines'])) {
                $_SESSION['search_engines'] = $newOrder;
                saveJsonData(dataPath('search_engines.json'), $_SESSION['search_engines']);
            }
        }
    }

    elseif (isset($_POST['save_general_settings'])) {
        $_SESSION['favorites_only'] = !empty($_POST['favorites_only']);
        $_SESSION['enable_bookmarks'] = !empty($_POST['enable_bookmarks']);

        $allowed = ['auto', 'light', 'dark'];
        $scheme = in_array($_POST['color_scheme'], $allowed) ? $_POST['color_scheme'] : 'auto';
        $_SESSION['color_scheme'] = $scheme;

        $_SESSION['timezone'] = isset($_POST['timezone']) ? trim($_POST['timezone']) : '';

        $hiddenCategories = [];
        if (isset($_POST['hidden_categories']) && is_array($_POST['hidden_categories'])) {
            $hiddenCategories = array_map('trim', $_POST['hidden_categories']);
        }
        $_SESSION['hidden_categories'] = $hiddenCategories;

        if (!DEMO_MODE) {
            $settingsFile = dataPath('general_settings.json');
            $settings = [];
            if (file_exists($settingsFile)) {
                $settings = json_decode(file_get_contents($settingsFile), true) ?: [];
            }

            $settings['favorites_only'] = !empty($_SESSION['favorites_only']);
            $settings['enable_bookmarks'] = !empty($_SESSION['enable_bookmarks']);
            $settings['color_scheme'] = $_SESSION['color_scheme'];
            $settings['timezone'] = $_SESSION['timezone'];
            $settings['hidden_categories'] = $_SESSION['hidden_categories'];
            $settings['default_search_engine'] = $_SESSION['default_search_engine'];

            saveJsonData($settingsFile, $settings);
        }
    }

    elseif (isset($_POST['save_autocomplete_settings'])) {
        $_SESSION['enable_autocomplete'] = !empty($_POST['enable_autocomplete']);
        $_SESSION['ollama_autocomplete_streaming'] = !empty($_POST['ollama_autocomplete_streaming']);

        $_SESSION['ollama_autocomplete_endpoint'] = isset($_POST['ollama_autocomplete_endpoint']) ? trim($_POST['ollama_autocomplete_endpoint']) : 'http://localhost:11434';

        $_SESSION['ollama_autocomplete_model'] = isset($_POST['ollama_autocomplete_model']) ? trim($_POST['ollama_autocomplete_model']) : 'llama3.2';

        $_SESSION['ollama_autocomplete_system_prompt'] = isset($_POST['ollama_autocomplete_system_prompt']) ? trim($_POST['ollama_autocomplete_system_prompt']) : '/no_think You are a search suggestion assistant. Given a partial user query, return the most likely and relevant completion to follow it. Only reply with the completion text to append to the existing query. No explanations, formatting, or quotation marks. Do not answer questions or queries, only return the most likely and relevant completion to follow it. Keep suggestions concise, natural, and contextually appropriate. If the input is a mathematical expression ending in \'= \', respond only with the correct numerical solution.';

        if (!DEMO_MODE) {
            $settingsFile = dataPath('autocomplete_settings.json');
            $settings = [];
            if (file_exists($settingsFile)) {
                $settings = json_decode(file_get_contents($settingsFile), true) ?: [];
            }

            $settings['enable_autocomplete'] = !empty($_SESSION['enable_autocomplete']);
            $settings['ollama_autocomplete_streaming'] = !empty($_SESSION['ollama_autocomplete_streaming']);
            $settings['ollama_autocomplete_endpoint'] = $_SESSION['ollama_autocomplete_endpoint'];
            $settings['ollama_autocomplete_model'] = $_SESSION['ollama_autocomplete_model'];
            $settings['ollama_autocomplete_system_prompt'] = $_SESSION['ollama_autocomplete_system_prompt'];

            saveJsonData($settingsFile, $settings);
        }
    }

    header('Location: ' . $_SERVER['PHP_SELF']);
    exit;
}

usort($_SESSION['bookmarks'], function($a, $b) {
    return strcasecmp($a['name'], $b['name']);
});

$categories = [];
foreach ($_SESSION['bookmarks'] as $bookmark) {
    $bookmarkCategories = explode(',', $bookmark['category']);
    foreach ($bookmarkCategories as $category) {
        $category = trim($category);
        if (!empty($category) && !in_array($category, $categories)) {
            $categories[] = $category;
        }
    }
}
sort($categories);

$favoritesExist = false;
foreach ($_SESSION['bookmarks'] as $bookmark) {
    $bookmarkCategories = array_map('trim', explode(',', $bookmark['category']));
    if (in_array('Favorites', $bookmarkCategories)) {
        $favoritesExist = true;
        break;
    }
}
if ($favoritesExist) {
    $categories = array_diff($categories, ['Favorites']);
    array_unshift($categories, 'Favorites');
}

$currentSearchURL = "";
foreach ($_SESSION['search_engines'] as $engine) {
    if ($engine['name'] === $_SESSION['default_search_engine']) {
        $currentSearchURL = $engine['url'];
        break;
    }
}
?>

<!DOCTYPE html>
<html lang="en" <?php echo isset($_SESSION['color_scheme']) && $_SESSION['color_scheme'] !== 'auto' ? 'prefers-color-scheme="' . htmlspecialchars($_SESSION['color_scheme']) . '"' : ''; ?>>
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <?php if (!DEMO_MODE): ?>
        <title>New Tab</title>
    <?php else: ?>
        <title>New Tab (Demo)</title>
    <?php endif; ?>
    <link rel="icon" href="favicon.ico" type="image/x-icon">
    <link id="dynamic-favicon" rel="icon" href="">
    <link rel="stylesheet" href="styles.css">
    <script src="initial.js"></script>
    <script>
        const currentSearchURL = "<?php echo $currentSearchURL; ?>";
        const bookmarks = <?php echo json_encode($_SESSION['bookmarks']); ?>;
        const userTimezone = "<?php echo addslashes($_SESSION['timezone']); ?>";

        const originalOrder = [
            <?php foreach ($_SESSION['search_engines'] as $index => $engine): ?>
                "<?php echo addslashes($engine['name']); ?>",
            <?php endforeach; ?>
        ];
        
        const originalGeneralSettings = {
            favorites_only: <?php echo !empty($_SESSION['favorites_only']) ? 'true' : 'false'; ?>,
            enable_bookmarks: <?php echo !empty($_SESSION['enable_bookmarks']) ? 'true' : 'false'; ?>,
            color_scheme: "<?php echo addslashes($_SESSION['color_scheme']); ?>"
        };
    </script>
</head>
<body>
    <div class="container">
        <div class="header">
            <div class="clock" id="clock"></div>
            <div class="date" id="date"></div>
            <?php if (DEMO_MODE): ?>
                <p><strong>Demo Mode</strong> — <small>Changes will not be saved.</small></p>
            <?php endif; ?>
        </div>
        
        <div class="inner-container">
            <form action="" method="GET" id="searchForm" class="form search-form search-container" onsubmit="return handleSearchSubmit(event);">
                <input type="text" name="q" id="searchInput" placeholder="Search with <?php echo htmlspecialchars($_SESSION['default_search_engine']); ?>..." class="search-input" autocomplete="off" spellcheck="false" autofocus>
                <input type="hidden" name="scrollPosition" class="scrollPosition">

                <!--div class="autocomplete-container">
                    <div class="completion-overlay" id="completionOverlay"></div>

                    <div class="loading-indicator" id="loadingIndicator" style="display: none;">
                        <span class="spinner"></span>
                    </div>

                    <div id="retryButtonContainer" class="autocomplete-retry-btn-container" style="display:none;">
                        <button id="retryButton" class="autocomplete-retry-btn" title="Retry">&#x21bb;</button>
                    </div>
                </div-->

                <div class="search-button-group">
                    <button type="submit" class="search-button">
                        <svg style="height:1em;" viewBox="0 0 12 13">
                            <g stroke-width="2" fill="none">
                                <path d="M11.29 11.71l-4-4"/>
                                <circle cx="5" cy="5" r="4"/>
                            </g>
                        </svg>
                    </button>
                    <button type="button" class="search-dropdown-toggle" onclick="toggleSearchDropdown()"></button>
                    <div id="searchDropdown" class="search-dropdown">
                        <?php foreach ($_SESSION['search_engines'] as $engine): ?>
                            <?php if ($engine['name'] === $_SESSION['default_search_engine']) continue; ?>
                            <div class="search-dropdown-item" 
                                onclick="searchWithEngine('<?php echo htmlspecialchars($engine['url']); ?>')">
                                <?php echo htmlspecialchars($engine['name']); ?>
                            </div>
                        <?php endforeach; ?>
                    </div>
                </div>
                <input type="hidden" id="searchEngineUrl" name="engine_url" value="">
                <div id="bookmarkSuggestions" class="bookmark-suggestions-dropdown"></div>
            </form>
        </div>
        
        <?php if (!empty($_SESSION['bookmarks']) && $_SESSION['enable_bookmarks']): ?>
            <div class="inner-container secondary-inner-container">
                <h2 class="container-title">Bookmarks</h2>

                <?php foreach ($categories as $category): ?>
                    <?php if (!empty($_SESSION['favorites_only']) && $category !== 'Favorites') continue; ?>
                    <?php if (in_array($category, $_SESSION['hidden_categories'])) continue; ?>
                    <div class="inner-inner-container">
                        <h2 class="category-title"><?php echo htmlspecialchars($category); ?></h2>

                        <div class="bookmarks-grid">
                            <?php foreach ($_SESSION['bookmarks'] as $index => $bookmark): ?>
                                <?php 
                                $bookmarkCategories = array_map('trim', explode(',', $bookmark['category']));
                                if (in_array($category, $bookmarkCategories)):
                                    if (!empty($_SESSION['favorites_only']) && !in_array('Favorites', $bookmarkCategories)) continue;
                                ?>

                                    <div class="bookmark-item">
                                        <a href="<?php echo htmlspecialchars($bookmark['url']); ?>" class="bookmark-link">
                                            <img src="<?php echo htmlspecialchars($bookmark['image']); ?>" class="bookmark-image">
                                            <hr class="bookmark-item-rule">
                                            <p><?php echo htmlspecialchars($bookmark['name']); ?></p>
                                        </a>
                                        
                                        <div class="bookmark-actions">
                                            <form method="post" class="form" style="display:inline;">
                                                <input type="hidden" name="bookmark_index" value="<?php echo $index; ?>">
                                                <input type="hidden" name="scrollPosition" class="scrollPosition">
                                                <button type="submit" name="favorite_bookmark" class="favorite-bookmark"
                                                    title="<?php echo in_array('Favorites', $bookmarkCategories) ? 'Remove from Favorites' : 'Add to Favorites'; ?>"
                                                    style="<?php if (in_array('Favorites', $bookmarkCategories)) echo 'color:var(--yellow);'; ?>">
                                                    <?php echo in_array('Favorites', $bookmarkCategories) ? '★' : '☆'; ?>
                                                </button>
                                            </form>

                                            <div>
                                                <button type="button" class="edit-bookmark" 
                                                        onclick="editBookmark(<?php echo $index; ?>, 
                                                        '<?php echo addslashes(htmlspecialchars($bookmark['name'])); ?>', 
                                                        '<?php echo addslashes(htmlspecialchars($bookmark['url'])); ?>', 
                                                        '<?php echo addslashes(htmlspecialchars($bookmark['category'])); ?>')" 
                                                        title="Edit bookmark">
                                                        ✏️
                                                </button>

                                                <form method="post" class="form" style="display: inline;" onsubmit="return confirm('Are you sure you want to delete this bookmark?');">
                                                    <input type="hidden" name="bookmark_index" value="<?php echo $index; ?>">
                                                    <input type="hidden" name="scrollPosition" class="scrollPosition">
                                                    <button type="submit" name="delete_bookmark" class="delete-bookmark" title="Delete bookmark">×</button>
                                                </form>
                                            </div>
                                        </div>
                                    </div>
                                <?php endif; ?>
                            <?php endforeach; ?>
                        </div>
                    </div>
                <?php endforeach; ?>
            </div>
        <?php endif; ?>

        <div id="settingsToggle" class="settings-toggle" onclick="toggleSettings()">⚙️</div>
        
        <div id="editBookmarkModal" class="edit-modal">
            <div class="edit-modal-content">
                <div class="modal-header">
                    <h3>Edit Bookmark</h3>
                    <button class="modal-close" onclick="closeEditBookmarkModal()">×</button>
                </div>

                <form method="post" class="form" action="" enctype="multipart/form-data">
                    <input type="hidden" id="edit_bookmark_index" name="bookmark_index">
                    <input type="hidden" name="scrollPosition" class="scrollPosition">

                    <div class="form-group">
                        <label for="edit_bookmark_name">Name:</label>
                        <input type="text" id="edit_bookmark_name" name="bookmark_name" required>
                    </div>

                    <div class="form-group">
                        <label for="edit_bookmark_url">URL:</label>
                        <input type="text" id="edit_bookmark_url" name="bookmark_url" required>
                    </div>

                    <label for="bookmark_image">Image: </label>
                    <div class="form-group image-upload">
                        <span>
                            <input 
                                type="file" 
                                id="bookmark_image" 
                                name="bookmark_image" 
                                accept="image/*,.svg"
                                <?php if (DEMO_MODE): ?>
                                    disabled
                                    title="File uploads are disabled in demo mode"
                                <?php endif; ?>
                            >
                        </span>

                        <label style="margin-bottom: 0;">
                            <input type="checkbox" name="reset_bookmark_image" id="reset_bookmark_image" class="button-toggle">
                            Auto-detect Image
                        </label>
                    </div>

                    <div class="form-group">
                        <label for="edit_bookmark_category">Categories (comma-separated):</label>
                        <input type="text" id="edit_bookmark_category" name="bookmark_category" list="categories" required>
                        <datalist id="edit_categories">
                            <?php foreach ($categories as $category): ?>
                                <option value="<?php echo htmlspecialchars($category); ?>">
                            <?php endforeach; ?>
                        </datalist>
                    </div>
                    
                    <button type="submit" name="edit_bookmark">Save Changes</button>
                </form>
            </div>
        </div>
        
        <div id="editSearchEngineModal" class="edit-modal">
            <div class="edit-modal-content">
                <div class="modal-header">
                    <h3>Edit Search Engine</h3>
                    <button class="modal-close" onclick="closeEditSearchEngineModal()">×</button>
                </div>

                <form method="post" class="form" action="">
                    <input type="hidden" id="edit_search_engine_index" name="search_engine_index">
                    <input type="hidden" name="scrollPosition" class="scrollPosition">

                    <div class="form-group">
                        <label for="edit_search_engine_name">Name:</label>
                        <input type="text" id="edit_search_engine_name" name="search_engine_name" required>
                    </div>

                    <div class="form-group">
                        <label for="edit_search_engine_url">Search URL:</label>
                        <input type="text" id="edit_search_engine_url" name="search_engine_url" required>
                    </div>

                    <button type="submit" name="edit_search_engine">Save Changes</button>
                </form>
            </div>
        </div>
        
        <div id="backdrop"></div>
        <div id="settingsPopup">
            <div id="settingsContent" class="settings-content modal-container">
                <div class="modal-header">
                    <h3>Settings</h3>
                    <button class="modal-close" onclick="toggleSettings()">×</button>
                </div>
                
                <div class="form-grid top-elements">
                    <div class="form-section">
                        <h3>Add Bookmark</h3>

                        <form method="post" class="form" action="">
                            <div class="form-group">
                                <label for="bookmark_name">Name:</label>
                                <input type="text" id="bookmark_name" name="bookmark_name" required>
                            </div>

                            <div class="form-group">
                                <label for="bookmark_url">URL:</label>
                                <input type="text" id="bookmark_url" name="bookmark_url" required placeholder="https://">
                            </div>

                            <div class="form-group">
                                <label for="bookmark_category">Categories (comma-separated):</label>
                                <input type="text" id="bookmark_category" name="bookmark_category" list="categories" required>

                                <datalist id="categories">
                                    <?php foreach ($categories as $category): ?>
                                        <option value="<?php echo htmlspecialchars($category); ?>">
                                    <?php endforeach; ?>
                                </datalist>
                            </div>

                            <button type="submit" name="add_bookmark">Add Bookmark</button>
                        </form>
                    </div>
                                    
                    <div class="form-section">
                        <h3>Add Search Engine</h3>

                        <form method="post" class="form" action="">
                            <div class="form-group">
                                <label for="search_engine_name">Name:</label>
                                <input type="text" id="search_engine_name" name="search_engine_name" required>
                            </div>

                            <div class="form-group">
                                <label for="search_engine_url">Search URL:</label>
                                <input type="text" id="search_engine_url" name="search_engine_url" required placeholder="https://example.com/search?q=">
                            </div>

                            <button type="submit" name="add_search_engine">Add Search Engine</button>
                        </form>
                    </div>
                </div>

                <div class="form-section">
                    <h3>Manage Search Engines</h3>
                    <form method="post" class="form" id="searchEnginesForm">
                        <input type="hidden" name="search_engines_order" id="search_engines_order" value="">
                        <div class="search-engines-list" id="searchEnginesList">
                            <?php foreach ($_SESSION['search_engines'] as $index => $engine): ?>
                                <div class="search-engine-item" draggable="true" data-index="<?php echo $index; ?>">
                                    <span class="drag-handle">☰</span>
                                    <span><?php echo htmlspecialchars($engine['name']); ?></span>

                                    <div class="engine-actions">
                                        <?php if ($engine['name'] === $_SESSION['default_search_engine']): ?>
                                            <span class="default-indicator">Default</span>
                                        <?php endif; ?>

                                        <?php if ($engine['name'] !== $_SESSION['default_search_engine']): ?>
                                            <button type="submit" name="set_default_search" value="<?php echo htmlspecialchars($engine['name']); ?>" class="make-default-btn">Make Default</button>
                                        <?php endif; ?>

                                        <div class="engine-edit-delete">
                                            <button type="button" class="edit-engine-btn"
                                                onclick="editSearchEngine(<?php echo $index; ?>, 
                                                '<?php echo addslashes(htmlspecialchars($engine['name'])); ?>', 
                                                '<?php echo addslashes(htmlspecialchars($engine['url'])); ?>')">
                                                Edit
                                            </button>

                                            <?php if (count($_SESSION['search_engines']) > 1): ?>
                                                <button type="submit" name="delete_search_engine" value="<?php echo $index; ?>" class="delete-engine-btn"
                                                    onclick="return confirm('Are you sure you want to delete this search engine?');">Delete</button>
                                            <?php endif; ?>
                                        </div>
                                    </div>
                                </div>
                            <?php endforeach; ?>
                        </div>

                        <div id="placementButtons">
                            <button type="submit" name="apply_search_engines_order" class="apply-settings-btn">
                                Apply
                            </button>
                            <button type="button" id="resetPlacementBtn" class="apply-settings-btn delete-engine-btn">Reset</button>
                        </div>
                    </form>
                </div>

                <div class="form-section">
                    <h3>General Settings</h3>
                    <form method="post" class="form" id="generalSettingsForm">
                        <label>
                            <input type="checkbox" name="enable_bookmarks" id="enable_bookmarks" class="button-toggle"
                                <?php if (!empty($_SESSION['enable_bookmarks'])) echo 'checked'; ?>>
                            Display the bookmarks section
                        </label>

                        <label>
                            <input type="checkbox" name="favorites_only" id="favorites_only" class="button-toggle"
                                <?php if (!empty($_SESSION['favorites_only'])) echo 'checked'; ?>>
                            Only display favorite bookmarks
                        </label>

                        <label for="color_scheme" style="margin-top:1em;">Color Scheme:</label>
                        <select name="color_scheme" id="color_scheme">
                            <option value="auto" <?php if ($_SESSION['color_scheme'] === 'auto') echo 'selected'; ?>>Auto (System)</option>
                            <option value="light" <?php if ($_SESSION['color_scheme'] === 'light') echo 'selected'; ?>>Light</option>
                            <option value="dark" <?php if ($_SESSION['color_scheme'] === 'dark') echo 'selected'; ?>>Dark</option>
                        </select>

                        <div class="form-group" style="margin-top:1em;">
                            <label for="timezone">Timezone:</label>
                            <input type="text" id="timezone" name="timezone" placeholder="Auto-detected"
                                value="<?php echo htmlspecialchars($_SESSION['timezone']); ?>">
                            <small style="color:var(--subtext0);">Leave empty for auto-detection. Example: <code>Europe/Berlin</code>, <code>America/New_York</code></small>
                        </div>

                        <?php if (!empty($categories)): ?>
                        <div class="form-group" style="margin-top:1em;">
                            <label style="margin-bottom:0.75em;">Hidden Categories:</label>
                            <div class="category-visibility-list">
                                <?php foreach ($categories as $cat): ?>
                                    <label>
                                        <input type="checkbox" name="hidden_categories[]" value="<?php echo htmlspecialchars($cat); ?>" class="button-toggle"
                                            <?php if (in_array($cat, $_SESSION['hidden_categories'])) echo 'checked'; ?>>
                                        <?php echo htmlspecialchars($cat); ?>
                                    </label>
                                <?php endforeach; ?>
                            </div>
                        </div>
                        <?php endif; ?>

                        <br>

                        <button type="submit" name="save_general_settings" style="margin-top:1em;">Save Settings</button>
                        <button type="button" id="resetGeneralSettingsBtn" class="save_general_settings delete-engine-btn">Reset</button>
                    </form>
                </div>

                <!--div class="form-section">
                    <h3>Autocomplete Settings</h3>

                    <div class="error-message" id="ollamaAutocompleteErrorMessage"></div>

                    <div class="ollama-autocomplete-instructions">
                        <h4>Instructions:</h4>
                        <ul>
                            <li>Type your search query and wait 2 seconds for the autocompletion to start generating</li>
                            <li>Press <strong>Right Arrow</strong> or <strong>click</strong>/<strong>tap</strong> the suggestion to accept it</li>
                            <li>Configure the settings below to customize behavior</li>
                            <li>Enable streaming to see real-time completion generation</li>
                        </ul>
                    </div>

                    <form method="post" class="form" id="autocompleteSettingsForm">
                        <label>
                            <input type="checkbox" name="enable_autocomplete" id="enable_autocomplete" class="button-toggle"
                                <?php // if (!empty($_SESSION['enable_autocomplete'])) echo 'checked'; ?>>
                            Enable autocomplete
                        </label>

                        <label>
                            <input type="checkbox" name="ollama_autocomplete_streaming" id="ollama_autocomplete_streaming" class="button-toggle"
                                <?php // if (!empty($_SESSION['ollama_autocomplete_streaming'])) echo 'checked'; ?>>
                            Enable streaming
                        </label>

                        <div class="form-group">
                            <label for="ollama_autocomplete_endpoint">Ollama endpoint:</label>
                            <input type="text" id="ollama_autocomplete_endpoint" name="ollama_autocomplete_endpoint" required placeholder="https://"
                                value="<?php // echo isset($_SESSION['ollama_autocomplete_endpoint']) ? htmlspecialchars($_SESSION['ollama_autocomplete_endpoint']) : 'http://localhost:11434'; ?>">
                        </div>

                        <div class="form-group">
                            <label for="ollama_autocomplete_model">Model:</label>
                            <input type="text" id="ollama_autocomplete_model" name="ollama_autocomplete_model" required placeholder="llama3.2" 
                                value="<?php // echo isset($_SESSION['ollama_autocomplete_model']) ? htmlspecialchars($_SESSION['ollama_autocomplete_model']) : 'llama3.2'; ?>">
                        </div>

                        <div class="form-group">
                            <label for="ollama_autocomplete_system_prompt">System prompt:</label>
                            <input type="text" id="ollama_autocomplete_system_prompt" name="ollama_autocomplete_system_prompt" list="categories" required
                                value="<?php // echo isset($_SESSION['ollama_autocomplete_system_prompt']) ? htmlspecialchars($_SESSION['ollama_autocomplete_system_prompt']) : '/no_think You are a search suggestion assistant. Given a partial user query, return the most likely and relevant completion to follow it. Only reply with the completion text to append to the existing query. No explanations, formatting, or quotation marks. Do not answer questions or queries, only return the most likely and relevant completion to follow it. Keep suggestions concise, natural, and contextually appropriate. If the input is a mathematical expression ending in \'= \', respond only with the correct numerical solution.'; ?>">
                        </div>

                        <button type="submit" name="save_autocomplete_settings">Save Settings</button>
                        <button type="button" id="resetAutocompleteSettingsBtn" class="save_autocomplete_settings delete-engine-btn">Reset</button>
                    </form>
                </div-->

                <p class="settings-content-footer">
                    Made with <a>&#9829;</a> by Blomblo <a style="color: var(--overlay0);">•</a> <a href="https://github.com/mrblomblo" title="Visit Blomblo's GitHub page">GitHub</a>
                </p>
            </div>
        </div>
    </div>

    <script src="script.js"></script>
</body>
</html>
