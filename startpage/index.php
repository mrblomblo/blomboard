<?php
session_start();

$_SESSION['bookmarks'] = $_SESSION['bookmarks'] ?? [];
$_SESSION['search_engines'] = $_SESSION['search_engines'] ?? [];

error_reporting(E_ALL);
ini_set('display_errors', 1);

function dataPath($filename) {
    return __DIR__ . '/data/' . $filename;
}

if (!isset($_SESSION['bookmarks'])) {
    $bookmarksFile = dataPath('bookmarks.json');
    if (file_exists($bookmarksFile)) {
        $_SESSION['bookmarks'] = json_decode(file_get_contents($bookmarksFile), true) ?: [];
        foreach ($_SESSION['bookmarks'] as &$bookmark) {
            if (!isset($bookmark['image'])) {
                $domain = parse_url($bookmark['url'], PHP_URL_HOST);
                $bookmark['image'] = 'https://icons.duckduckgo.com/ip3/' . urlencode($domain) . '.ico';
            }
        }
    } else {
        $_SESSION['bookmarks'] = [
            ["name" => "Google", "url" => "https://google.com", "category" => "Search", "image" => "https://icons.duckduckgo.com/ip3/google.com.ico"],
            ["name" => "YouTube", "url" => "https://youtube.com", "category" => "Entertainment", "image" => "https://icons.duckduckgo.com/ip3/youtube.com.ico"],
            ["name" => "GitHub", "url" => "https://github.com", "category" => "Development", "image" => "https://icons.duckduckgo.com/ip3/github.com.ico"],
            ["name" => "Wikipedia", "url" => "https://wikipedia.org", "category" => "Knowledge", "image" => "https://icons.duckduckgo.com/ip3/wikipedia.org.ico"],
            ["name" => "Stack Overflow", "url" => "https://stackoverflow.com", "category" => "Development", "image" => "https://icons.duckduckgo.com/ip3/stackoverflow.com.ico"],
            ["name" => "Reddit", "url" => "https://reddit.com", "category" => "Social Media", "image" => "https://icons.duckduckgo.com/ip3/reddit.com.ico"]
        ];
        if (!is_dir(__DIR__ . '/data')) {
            mkdir(__DIR__ . '/data', 0755, true);
        }
        file_put_contents($bookmarksFile, json_encode($_SESSION['bookmarks'], JSON_PRETTY_PRINT));
    }
}

if (!isset($_SESSION['search_engines'])) {
    $searchEnginesFile = dataPath('search_engines.json');
    if (file_exists($searchEnginesFile)) {
        $_SESSION['search_engines'] = json_decode(file_get_contents($searchEnginesFile), true) ?? [];
    } else {
        $_SESSION['search_engines'] = [
            ["name" => "Google", "url" => "https://google.com/search?q="],
            ["name" => "DuckDuckGo", "url" => "https://duckduckgo.com/?q="],
            ["name" => "Bing", "url" => "https://bing.com/search?q="],
            ["name" => "YouTube", "url" => "https://youtube.com/results?search_query="]
        ];
        file_put_contents($searchEnginesFile, json_encode($_SESSION['search_engines'], JSON_PRETTY_PRINT));
    }
}

if (!isset($_SESSION['default_search_engine']) && !empty($_SESSION['search_engines'])) {
    $_SESSION['default_search_engine'] = $_SESSION['search_engines'][0]['name'];
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (isset($_POST['add_bookmark'])) {
        $imagePath = handleImageUpload('bookmark_image');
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
        $result = file_put_contents(
            dataPath('bookmarks.json'),
            json_encode($_SESSION['bookmarks'], JSON_PRETTY_PRINT)
        );
        if ($result === false) {
            die('Error saving bookmarks: Check directory permissions');
        }

        cleanupUploads(); 
    }
    
    if (isset($_POST['edit_bookmark'])) {
        $index = $_POST['bookmark_index'];
        if (isset($_SESSION['bookmarks'][$index])) {
            $imagePath = handleImageUpload('bookmark_image');
            if (!$imagePath) {
                $domain = parse_url($_POST['bookmark_url'], PHP_URL_HOST);
                $imagePath = 'https://icons.duckduckgo.com/ip3/' . urlencode($domain) . '.ico';
            }
            $_SESSION['bookmarks'][$index] = [
                "name" => $_POST['bookmark_name'],
                "url" => $_POST['bookmark_url'],
                "category" => $_POST['bookmark_category'],
                "image" => $imagePath
            ];
            $result = file_put_contents(
                dataPath('bookmarks.json'),
                json_encode($_SESSION['bookmarks'], JSON_PRETTY_PRINT)
            );
            if ($result === false) {
                die('Error saving bookmarks: Check directory permissions');
            }

            cleanupUploads(); 
        }
    }
    
    if (isset($_POST['add_search_engine'])) {
        $newSearchEngine = [
            "name" => $_POST['search_engine_name'],
            "url" => $_POST['search_engine_url']
        ];
        $_SESSION['search_engines'][] = $newSearchEngine;
        
        if (!is_dir('data')) {
            mkdir('data', 0755, true);
        }
        file_put_contents(dataPath('search_engines.json'), json_encode($_SESSION['search_engines'], JSON_PRETTY_PRINT));
    }
    
    if (isset($_POST['edit_search_engine'])) {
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
            
            file_put_contents(dataPath('search_engines.json'), json_encode($_SESSION['search_engines'], JSON_PRETTY_PRINT));
        }
    }
    
    if (isset($_POST['set_default_search'])) {
        $_SESSION['default_search_engine'] = $_POST['default_search_engine'];
    }
    
    if (isset($_POST['delete_bookmark'])) {
        $index = $_POST['bookmark_index'];
        if (isset($_SESSION['bookmarks'][$index])) {
            array_splice($_SESSION['bookmarks'], $index, 1);
            file_put_contents(dataPath('bookmarks.json'), json_encode($_SESSION['bookmarks'], JSON_PRETTY_PRINT));
        }
        cleanupUploads(); 
    }
    
    if (isset($_POST['delete_search_engine'])) {
        $index = $_POST['search_engine_index'];
        if (isset($_SESSION['search_engines'][$index])) {
            if (count($_SESSION['search_engines']) > 1) {
                if ($_SESSION['default_search_engine'] === $_SESSION['search_engines'][$index]['name']) {
                    $_SESSION['default_search_engine'] = $_SESSION['search_engines'][0]['name'];
                }
                
                array_splice($_SESSION['search_engines'], $index, 1);
                file_put_contents(dataPath('search_engines.json'), json_encode($_SESSION['search_engines'], JSON_PRETTY_PRINT));
            }
        }
    }
    
    header('Location: ' . $_SERVER['PHP_SELF']);
    exit;
}

function handleImageUpload($fieldName) {
    if (isset($_FILES[$fieldName])) {
        $file = $_FILES[$fieldName];
        
        if ($file['error'] !== UPLOAD_ERR_OK) return null;

        $uploadDir = __DIR__ . '/uploads/';
        $filename = uniqid() . '_' . basename($file['name']);
        $targetFile = $uploadDir . $filename;
        $mimeType = mime_content_type($file['tmp_name']);

        if (!is_dir($uploadDir)) {
            mkdir($uploadDir, 0755, true);
        }

        if ($mimeType === 'image/svg+xml') {
            $svgContent = file_get_contents($file['tmp_name']);
            if (stripos($svgContent, '<script') !== false) {
                return null;
            }
            
            $sanitized = preg_replace('/on\w+="[^"]*"/', '', $svgContent);
            file_put_contents($targetFile, $sanitized);
            return 'uploads/' . $filename;
        }
        else {
            list($width, $height) = getimagesize($file['tmp_name']);
            $size = min($width, $height);
            $image = imagecreatefromstring(file_get_contents($file['tmp_name']));
            $cropped = imagecrop($image, [
                'x' => ($width - $size)/2, 
                'y' => ($height - $size)/2, 
                'width' => $size, 
                'height' => $size
            ]);
            imagejpeg($cropped, $targetFile, 90);
            imagedestroy($image);
            imagedestroy($cropped);
            return 'uploads/' . $filename;
        }
    }

    return null;
}

function cleanupUploads() {
    $uploadsDir = __DIR__ . '/uploads/';
    $dataDir = __DIR__ . '/data/';
    $referenced = [];

    foreach (glob($dataDir . '*.json') as $jsonFile) {
        $json = json_decode(file_get_contents($jsonFile), true);
        if (is_array($json)) {
            array_walk_recursive($json, function ($value) use (&$referenced) {
                if (is_string($value) && strpos($value, 'uploads/') === 0) {
                    $referenced[] = basename($value);
                }
            });
        }
    }

    foreach (glob($uploadsDir . '*') as $file) {
        if (is_file($file) && !in_array(basename($file), $referenced)) {
            @unlink($file);
        }
    }
}

$categories = [];
if (!empty($_SESSION['bookmarks'])) {
    foreach ($_SESSION['bookmarks'] as $bookmark) {
        $bookmarkCategories = explode(',', $bookmark['category']);
        foreach ($bookmarkCategories as $category) {
            $category = trim($category);
            if (!empty($category) && !in_array($category, $categories)) {
                $categories[] = $category;
            }
        }
    }
}
sort($categories);

$currentSearchURL = "";
foreach ($_SESSION['search_engines'] as $engine) {
    if ($engine['name'] === $_SESSION['default_search_engine']) {
        $currentSearchURL = $engine['url'];
        break;
    }
}
?>

<!DOCTYPE html>
<html lang="en" prefers-color-scheme="dark">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>My Start Page</title>
    <link rel="stylesheet" href="styles.css">
</head>
<body>
<div class="container">
        <div class="header">
            <div class="clock" id="clock"></div>
            <div class="date" id="date"></div>
        </div>
        
        <div class="search-container">
            <form action="" method="GET" id="searchForm" class="search-form">
                <input type="text" name="q" placeholder="Search the web..." class="search-input" autocomplete="off" autofocus>
                <button type="submit" class="search-button">Search</button>
            </form>
            <div class="search-options">
                <select id="searchEngineSelect" onchange="updateSearchEngine()">
                    <?php foreach ($_SESSION['search_engines'] as $engine): ?>
                        <option value="<?php echo htmlspecialchars($engine['url']); ?>" 
                            <?php echo ($engine['name'] === $_SESSION['default_search_engine']) ? 'selected' : ''; ?>>
                            <?php echo htmlspecialchars($engine['name']); ?>
                        </option>
                    <?php endforeach; ?>
                </select>
            </div>
        </div>
        
        <div class="bookmarks-container">
            <?php foreach ($categories as $category): ?>
                <div class="category">
                    <h2 class="category-title"><?php echo htmlspecialchars($category); ?></h2>
                    <div class="bookmarks-grid">
                        <?php foreach ($_SESSION['bookmarks'] as $index => $bookmark): ?>
                            <?php 
                            $bookmarkCategories = array_map('trim', explode(',', $bookmark['category']));
                            if (in_array($category, $bookmarkCategories)): 
                            ?>
                                <div class="bookmark-item">
                                    <img src="<?php echo $bookmark['image']; ?>" class="bookmark-image">
                                    <a href="<?php echo htmlspecialchars($bookmark['url']); ?>" class="bookmark-link">
                                        <?php echo htmlspecialchars($bookmark['name']); ?>
                                    </a>
                                    <div class="bookmark-actions">
                                        <button type="button" class="edit-bookmark" 
                                                onclick="editBookmark(<?php echo $index; ?>, 
                                                '<?php echo addslashes(htmlspecialchars($bookmark['name'])); ?>', 
                                                '<?php echo addslashes(htmlspecialchars($bookmark['url'])); ?>', 
                                                '<?php echo addslashes(htmlspecialchars($bookmark['category'])); ?>')" 
                                                title="Edit bookmark">✏️</button>
                                        <form method="post" style="display: inline;">
                                            <input type="hidden" name="bookmark_index" value="<?php echo $index; ?>">
                                            <button type="submit" name="delete_bookmark" class="delete-bookmark" title="Delete bookmark">×</button>
                                        </form>
                                    </div>
                                </div>
                            <?php endif; ?>
                        <?php endforeach; ?>
                    </div>
                </div>
            <?php endforeach; ?>
        </div>
        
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

                    <div class="form-group">
                        <label for="bookmark_image">Image (optional):</label>
                        <input type="file" id="bookmark_image" name="bookmark_image" accept="image/*,.svg">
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
        
        <div id="backdrop" style="display:none;"></div>
        <div id="settingsPopup" style="display:none;">
            <div id="settingsContent" class="settings-content modal-container">
                <h2>Settings</h2>
                                
                <div class="form-grid">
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
                                    
                <div class="form-section" style="margin-top: 20px;">
                    <h3>Manage Search Engines</h3>
                    <div class="search-engines-list">
                        <?php foreach ($_SESSION['search_engines'] as $index => $engine): ?>
                            <div class="search-engine-item">
                                <div>
                                    <span><?php echo htmlspecialchars($engine['name']); ?></span>
                                    <?php if ($engine['name'] === $_SESSION['default_search_engine']): ?>
                                        <span class="default-indicator">(Default)</span>
                                    <?php endif; ?>
                                </div>
                                <div class="engine-actions">
                                    <?php if ($engine['name'] !== $_SESSION['default_search_engine']): ?>
                                        <form method="post" style="display: inline;">
                                            <input type="hidden" name="default_search_engine" value="<?php echo htmlspecialchars($engine['name']); ?>">
                                            <button type="submit" name="set_default_search" class="make-default-btn">Make Default</button>
                                        </form>
                                    <?php endif; ?>

                                    <button type="button" class="edit-engine-btn" 
                                            onclick="editSearchEngine(<?php echo $index; ?>, 
                                            '<?php echo addslashes(htmlspecialchars($engine['name'])); ?>', 
                                            '<?php echo addslashes(htmlspecialchars($engine['url'])); ?>')">
                                        Edit
                                    </button>
                                    
                                    <?php if (count($_SESSION['search_engines']) > 1): ?>
                                        <form method="post" style="display: inline;">
                                            <input type="hidden" name="search_engine_index" value="<?php echo $index; ?>">
                                            <button type="submit" name="delete_search_engine" class="delete-engine-btn">Delete</button>
                                        </form>
                                    <?php endif; ?>
                                </div>
                            </div>
                        <?php endforeach; ?>
                    </div>
                </div>
            </div>
        </div>
    </div>

    <script src="script.js"></script>
</body>
</html>