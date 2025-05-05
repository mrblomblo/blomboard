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
        $_SESSION['search_engines'] = [];
    }
}

if (
    !isset($_SESSION['favorites_only']) ||
    !isset($_SESSION['enable_bookmarks']) ||
    !isset($_SESSION['enable_ai']) ||
    !isset($_SESSION['color_scheme'])
) {
    $generalSettingsFile = DEMO_MODE ? dataPath('demo_general_settings.json') : dataPath('general_settings.json');
    if (file_exists($generalSettingsFile)) {
        $settings = json_decode(file_get_contents($generalSettingsFile), true);
        $_SESSION['favorites_only'] = !empty($settings['favorites_only']);
        $_SESSION['enable_bookmarks'] = !empty($settings['enable_bookmarks']);
        $_SESSION['enable_ai'] = !empty($settings['enable_ai']);
        if (isset($settings['color_scheme'])) {
            $_SESSION['color_scheme'] = $settings['color_scheme'];
        }
    }
}

$_SESSION['bookmarks'] = $_SESSION['bookmarks'] ?? [];
$_SESSION['search_engines'] = $_SESSION['search_engines'] ?? [];
$_SESSION['favorites_only'] = $_SESSION['favorites_only'] ?? false;
$_SESSION['color_scheme'] = $_SESSION['color_scheme'] ?? 'auto';
$_SESSION['enable_ai'] = $_SESSION['enable_ai'] ?? false;
$_SESSION['enable_bookmarks'] = $_SESSION['enable_bookmarks'] ?? false;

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
        $_SESSION['default_search_engine'] = $_POST['default_search_engine'];
    }
    
    elseif (isset($_POST['delete_search_engine'])) {
        $index = $_POST['search_engine_index'];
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
        $_SESSION['enable_ai'] = !empty($_POST['enable_ai']);


        $allowed = ['auto', 'light', 'dark'];
        $scheme = in_array($_POST['color_scheme'], $allowed) ? $_POST['color_scheme'] : 'auto';
        $_SESSION['color_scheme'] = $scheme;

        if (!DEMO_MODE) {
            $settingsFile = dataPath('general_settings.json');
            $settings = [];
            if (file_exists($settingsFile)) {
                $settings = json_decode(file_get_contents($settingsFile), true) ?: [];
            }

            $settings['favorites_only'] = !empty($_SESSION['favorites_only']);
            $settings['enable_bookmarks'] = !empty($_SESSION['enable_bookmarks']);
            $settings['enable_ai'] = !empty($_SESSION['enable_ai']);

            $settings['color_scheme'] = $_SESSION['color_scheme'];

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
    <!--link rel="icon" href="favicon.ico" type="image/x-icon"-->
    <link id="dynamic-favicon" rel="icon" href="">
    <link rel="stylesheet" href="styles.css">
    <?php if ($_SESSION['enable_ai']): ?>
        <link rel="stylesheet" href="ai_inference.css">
    <?php endif; ?>
    <script src="initial.js"></script>
    <script>
        const currentSearchURL = "<?php echo $currentSearchURL; ?>";
        const bookmarks = <?php echo json_encode($_SESSION['bookmarks']); ?>;

        const originalOrder = [
            <?php foreach ($_SESSION['search_engines'] as $index => $engine): ?>
                "<?php echo addslashes($engine['name']); ?>",
            <?php endforeach; ?>
        ];
        
        const originalGeneralSettings = {
            favorites_only: <?php echo !empty($_SESSION['favorites_only']) ? 'true' : 'false'; ?>,
            enable_bookmarks: <?php echo !empty($_SESSION['enable_bookmarks']) ? 'true' : 'false'; ?>,
            enable_ai: <?php echo !empty($_SESSION['enable_ai']) ? 'true' : 'false'; ?>,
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
            <form action="" method="GET" id="searchForm" class="search-form" onsubmit="return handleSearchSubmit(event);">
            <input type="text" name="q" placeholder="Search with <?php echo htmlspecialchars($_SESSION['default_search_engine']); ?>..." class="search-input" autocomplete="off" autofocus>

                <div class="search-button-group">
                    <button type="submit" class="search-button">Search</button>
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
                <h2 class="bookmarks-title">Bookmarks</h2>
                <?php foreach ($categories as $category): ?>
                    <?php if (!empty($_SESSION['favorites_only']) && $category !== 'Favorites') continue; ?>
                    <div class="category">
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
                                            <img src="<?php echo $bookmark['image']; ?>" class="bookmark-image">
                                            <hr class="bookmark-item-rule">
                                            <p><?php echo htmlspecialchars($bookmark['name']); ?></p>
                                        </a>
                                        <div class="bookmark-actions">
                                            <form method="post" style="display:inline;">
                                                <input type="hidden" name="bookmark_index" value="<?php echo $index; ?>">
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

                                                <form method="post" style="display: inline;" onsubmit="return confirm('Are you sure you want to delete this bookmark?');">
                                                    <input type="hidden" name="bookmark_index" value="<?php echo $index; ?>">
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

        <?php if ($_SESSION['enable_ai']): ?>
            <div class="ai-container inner-container secondary-inner-container">
                <h1>Multi-Provider AI Chat Interface</h1>

                <div class="config-form">
                    <h2>API Configuration</h2>

                    <?php
                        require 'ai_inference.php';
                        
                        $settings = getSettings();
                        $selectedModels = [
                            'openai' => $settings['selected_openai_model'] ?? '',
                            'ollama' => $settings['selected_ollama_model'] ?? '',
                            'gemini' => $settings['selected_gemini_model'] ?? '',
                            'anthropic' => $settings['selected_anthropic_model'] ?? '',
                        ];
                    ?>
                    <script>
                        const selectedModels = <?= json_encode($selectedModels) ?>;

                        const providerCredentials = {
                            openai: {
                                apiKey: '<?= isset($settings['openai_api_key']) ? h($settings['openai_api_key']) : '' ?>',
                                baseUrl: ''
                            },
                            ollama: {
                                apiKey: '',
                                baseUrl: '<?= isset($settings['ollama_base_url']) ? h($settings['ollama_base_url']) : 'http://localhost:11434' ?>'
                            },
                            gemini: {
                                apiKey: '<?= isset($settings['gemini_api_key']) ? h($settings['gemini_api_key']) : '' ?>',
                                baseUrl: ''
                            },
                            anthropic: {
                                apiKey: '<?= isset($settings['anthropic_api_key']) ? h($settings['anthropic_api_key']) : '' ?>',
                                baseUrl: ''
                            }
                        };
                    </script>
                    <script src="ai_inference.js"></script>

                    <?php if (!empty($_SESSION['provider'])): ?>
                        <div class="config-status">
                            <strong>Current Configuration:</strong><br>
                            Provider: <?= h($_SESSION['provider']) ?><br>
                            Model: <?= h($_SESSION['model']) ?><br>
                            <?php if ($_SESSION['provider'] === 'ollama' && !empty($_SESSION['base_url'])): ?>
                                Base URL: <?= h($_SESSION['base_url']) ?><br>
                            <?php endif; ?>
                            <?php if ($_SESSION['provider'] !== 'ollama'): ?>
                                API Key: <?= substr($_SESSION['api_key'], 0, 5) . '...' ?><br>
                            <?php endif; ?>
                        </div>
                        <form method="post" action="" class="button-group">
                            <button type="submit" name="reset_config">Update Configuration</button>
                        </form>
                    <?php else: ?>
                        <form method="post" action="">
                            <div class="form-grid">
                                <div class="form-group">
                                    <label for="provider">Select Provider:</label>
                                    <select id="provider" name="provider" onchange="updateFormFields()">
                                        <?php foreach ($providers as $key => $provider_data): ?>
                                            <option value="<?= h($key) ?>" <?= ($provider === $key) ? 'selected' : '' ?>><?= h($provider_data['name']) ?></option>
                                        <?php endforeach; ?>
                                    </select>
                                </div>

                                <div class="form-group">
                                    <label for="model">Select Model:</label>
                                    <select id="model" name="model" disabled>
                                        <option value="">Please enter API key or URL first</option>
                                    </select>
                                </div>

                                <div class="form-group" id="api_key_group">
                                    <label for="api_key">API Key:</label>
                                    <input type="text" id="api_key" name="api_key" placeholder="Enter your API key..." value="" oninput="checkModelAvailability()">
                                </div>

                                <div class="form-group" id="base_url_group" style="display: none;">
                                    <label for="base_url">Base URL:</label>
                                    <input type="text" id="base_url" name="base_url" placeholder="http://localhost:11434" value="<?= isset($settings['ollama_base_url']) ? h($settings['ollama_base_url']) : 'http://localhost:11434' ?>" oninput="checkModelAvailability()">
                                </div>
                            </div>

                            <button type="submit" name="submit_config" id="submit_config" disabled>Save Configuration</button>
                        </form>

                        <div id="anthropic-instructions" class="ai-instructions">
                            <h3>Anthropic Setup Instructions</h3>
                            <p>
                                To use Anthropic, you need to <a href="https://console.anthropic.com/settings/keys" target="_blank">create an API key</a>
                            </p>
                        </div>

                        <div id="openai-instructions" class="ai-instructions">
                            <h3>OpenAI Setup Instructions</h3>
                            <p>
                                To use OpenAI, you need to <a href="https://platform.openai.com/api-keys" target="_blank">create an API key</a>
                            </p>
                        </div>

                        <div id="gemini-instructions" class="ai-instructions">
                            <h3>Google Gemini Setup Instructions</h3>
                            <p>
                                To use Google Gemini, you need to <a href="https://aistudio.google.com/app/apikey" target="_blank">create an API key</a>
                            </p>
                        </div>

                        <div id="ollama-instructions" class="ai-instructions">
                            <h3>Ollama Setup Instructions</h3>
                            <p>To use Ollama, you need to run the server on your local machine:</p>

                            <ol>
                                <li>
                                    <p>Open a terminal on your computer and run:</p>
                                    <div style="position: relative;">
                                        <code id="ollama-command">ollama serve</code>
                                        <button class="copy-btn" onclick="copyToClipboard('ollama-command')">Copy</button>
                                    </div>
                                </li>
                                <li>
                                    <p>Keep the terminal open while using this interface</p>
                                </li>
                                <li>
                                    <p>Verify your connection:</p>
                                    <button onclick="checkOllamaStatus()" class="secondary">Check Server Status</button>
                                    <div class="status-check">
                                        <span id="ollama-status-indicator" class="status-indicator status-unknown"></span>
                                        <span id="ollama-status-text">Status: Unknown</span>
                                    </div>
                                </li>
                            </ol>

                            <p><strong>Note:</strong> You need to have <a href="https://ollama.ai" target="_blank">Ollama installed</a> on your computer.</p>
                        </div>
                    <?php endif; ?>
                </div>
                                        
                <?php if (!empty($error_message)): ?>
                    <div class="error"><?= h($error_message) ?></div>
                <?php endif; ?>
                
                <!-- Chat Interface (only show if provider is configured) -->
                <?php if (!empty($_SESSION['provider'])): ?>
                    <div class="chat-form">
                        <h2>Chat</h2>
                        <form method="post" action="">
                            <textarea id="user_message" name="user_message" placeholder="Type your message here..." required></textarea>
                            <button type="submit" name="submit_message">Send Message</button>
                        </form>
                    </div>

                    <!-- Chat History -->
                    <?php if (!empty($_SESSION['chat_history'])): ?>
                        <div class="chat-history">
                            <h2>Conversation History</h2>
                            <?php foreach (array_reverse($_SESSION['chat_history']) as $message): ?>
                                <div class="message <?= $message['role'] === 'user' ? 'user-message' : 'ai-message' ?>">
                                    <div class="message-header"><?= $message['role'] === 'user' ? 'You:' : ucfirst($provider) . ':' ?></div>
                                    <div class="message-content"><?= $Parsedown->text($message['content']) ?></div>
                                </div>
                            <?php endforeach; ?>
                            
                            <div class="actions">
                                <form method="post" action="">
                                    <button type="submit" name="clear_history">Clear Conversation</button>
                                </form>
                            </div>
                        </div>
                    <?php endif; ?>
                <?php endif; ?>
            </div>
        <?php endif; ?>
        
        <div id="settingsToggle" class="settings-toggle" onclick="toggleSettings()">⚙️</div>
        
        <div id="editBookmarkModal" class="edit-modal">
            <div class="edit-modal-content">
                <div class="modal-header">
                    <h3>Edit Bookmark</h3>
                    <button class="modal-close" onclick="closeEditBookmarkModal()">×</button>
                </div>

                <form method="post" action="" enctype="multipart/form-data">
                    <input type="hidden" id="edit_bookmark_index" name="bookmark_index">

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

                <form method="post" action="">
                    <input type="hidden" id="edit_search_engine_index" name="search_engine_index">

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

                        <form method="post" action="">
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

                        <form method="post" action="">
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
                    <form method="post" id="searchEnginesForm">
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
                            <button
                                type="submit"
                                name="apply_search_engines_order"
                                class="apply-settings-btn"
                                <?php if (DEMO_MODE): ?>
                                    disabled
                                    title="Changing order of search engines is disabled in demo mode"
                                <?php endif; ?>>
                                Apply
                            </button>
                            <button type="button" id="resetPlacementBtn" class="apply-settings-btn delete-engine-btn">Reset</button>
                        </div>
                    </form>
                </div>

                <div class="form-section">
                    <h3>General Settings</h3>
                    <form method="post" id="generalSettingsForm">
                        <label>
                            <input type="checkbox" name="enable_bookmarks" id="enable_bookmarks" class="button-toggle"
                                <?php if (!empty($_SESSION['enable_bookmarks'])) echo 'checked'; ?>>
                            Display the bookmarks section
                        </label>

                        <label>
                            <input type="checkbox" name="favorites_only" id="favorites_only" class="button-toggle"
                                <?php if (!empty($_SESSION['favorites_only'])) echo 'checked'; ?>>
                            Show only favorite bookmarks
                        </label>

                        <label>
                            <input type="checkbox" name="enable_ai" id="enable_ai" class="button-toggle"
                                <?php if (!empty($_SESSION['enable_ai'])) echo 'checked'; ?>>
                            Enable AI-related features
                        </label>

                        <label for="color_scheme" style="margin-top:1em;">Color Scheme:</label>
                        <select name="color_scheme" id="color_scheme">
                            <option value="auto" <?php if ($_SESSION['color_scheme'] === 'auto') echo 'selected'; ?>>Auto (System)</option>
                            <option value="light" <?php if ($_SESSION['color_scheme'] === 'light') echo 'selected'; ?>>Light</option>
                            <option value="dark" <?php if ($_SESSION['color_scheme'] === 'dark') echo 'selected'; ?>>Dark</option>
                        </select>

                        <br>

                        <button type="submit" name="save_general_settings" style="margin-top:1em;">Save Settings</button>
                        <button type="button" id="resetGeneralSettingsBtn" class="save_general_settings delete-engine-btn">Reset</button>
                    </form>
                </div>

                <p class="settings-content-footer">
                    Made with <a>&#9829;</a> by Blomblo <a style="color: var(--overlay0);">•</a> <a href="https://github.com/mrblomblo" title="Visit Blomblo's GitHub page">GitHub</a>
                </p>
            </div>
        </div>
    </div>

    <script src="script.js"></script>
</body>
</html>