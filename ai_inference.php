<?php
include 'Parsedown.php';
$Parsedown = new Parsedown();

if (!isset($_SESSION['chat_history'])) {
    $_SESSION['chat_history'] = [];
}

if (!isset($_SESSION['ollama_status'])) {
    $_SESSION['ollama_status'] = 'unknown';
}

if (isset($_GET['fetch_ollama_models'])) {
    $base_url = isset($_GET['base_url']) ? $_GET['base_url'] : '';
    $result = getOllamaModels($base_url);
    header('Content-Type: application/json');
    echo json_encode($result);
    exit();
}

if (isset($_GET['fetch_models'])) {
    $provider = $_POST['provider'] ?? '';
    $api_key = $_POST['api_key'] ?? '';
    $base_url = $_POST['base_url'] ?? '';
    
    switch ($provider) {
        case 'openai':
            $result = getOpenAIModels($api_key);
            break;
        case 'gemini':
            $result = getGeminiModels($api_key);
            break;
        case 'anthropic':
            $result = getAnthropicModels($api_key);
            break;
        case 'ollama':
            $result = getOllamaModels($base_url);
            break;
        default:
            $result = ['success' => false, 'error' => 'Invalid provider'];
    }
    
    header('Content-Type: application/json');
    echo json_encode($result);
    exit();
}

$providers = [
    'openai' => [
        'name' => 'OpenAI',
        'endpoint' => 'https://api.openai.com/v1/chat/completions',
        'models' => []
    ],
    'ollama' => [
        'name' => 'Ollama',
        'endpoint' => 'http://localhost:11434/api/chat',
        'models' => []
    ],
    'gemini' => [
        'name' => 'Google Gemini',
        'endpoint' => 'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',
        'models' => []
    ],
    'anthropic' => [
        'name' => 'Anthropic',
        'endpoint' => 'https://api.anthropic.com/v1/messages',
        'models' => []
    ]
];

$api_key = $_SESSION['api_key'] ?? '';
$provider = $_SESSION['provider'] ?? 'openai';
$model = $_SESSION['model'] ?? 'gpt-3.5-turbo';
$base_url = $_SESSION['base_url'] ?? '';
$user_message = '';
$ai_response = '';
$error_message = '';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (isset($_POST['submit_config'])) {
        $provider = $_POST['provider'];
        $api_key = trim($_POST['api_key']);
        $model = $_POST['model'];
        $base_url = trim($_POST['base_url']);

        $settings = getSettings();

        if (!empty($api_key) || $provider === 'ollama') {
            $_SESSION['api_key'] = $api_key;
            $_SESSION['provider'] = $provider;
            $_SESSION['model'] = $model;
            $_SESSION['base_url'] = $base_url;

            switch ($provider) {
                case 'openai':
                    $_SESSION['openai_api_key'] = $api_key;
                    $settings['openai_api_key'] = $api_key;
                    $settings['selected_openai_model'] = $model;
                    saveSettings($settings);
                    break;
                case 'ollama':
                    $settings['ollama_base_url'] = $base_url;
                    $settings['selected_ollama_model'] = $model;
                    saveSettings($settings);
                    break;
                case 'gemini':
                    $_SESSION['gemini_api_key'] = $api_key;
                    $settings['gemini_api_key'] = $api_key;
                    $settings['selected_gemini_model'] = $model;
                    saveSettings($settings);
                    break;
                case 'anthropic':
                    $_SESSION['anthropic_api_key'] = $api_key;
                    $settings['anthropic_api_key'] = $api_key;
                    $settings['selected_anthropic_model'] = $model;
                    saveSettings($settings);
                    break;
            }
        } else {
            $error_message = "Please enter a valid API key.";
        }
    }
    
    if (isset($_POST['submit_message'])) {
        if (empty($_SESSION['provider']) || (empty($_SESSION['api_key']) && $_SESSION['provider'] !== 'ollama')) {
            $error_message = "Please configure the API settings first.";
        } else {
            $user_message = trim($_POST['user_message']);
            
            if (!empty($user_message)) {
                $_SESSION['chat_history'][] = ['role' => 'user', 'content' => $user_message];
                
                $current_provider = $_SESSION['provider'];
                $current_model = $_SESSION['model'];
                $current_api_key = $_SESSION['api_key'];
                $current_base_url = $_SESSION['base_url'];
                
                $response = callProviderAPI($current_provider, $current_model, $current_api_key, $current_base_url);
                
                if ($response['success']) {
                    $ai_response = $response['content'];
                    $_SESSION['chat_history'][] = ['role' => 'assistant', 'content' => $ai_response];
                } else {
                    $error_message = "API Error: " . $response['error'];
                }
            } else {
                $error_message = "Please enter a message.";
            }
        }
    }

    if (isset($_POST['start_ollama'])) {
        if ($_SESSION['provider'] === 'ollama') {
            $output = shell_exec('ollama serve 2>&1 &');
            $_SESSION['ollama_status'] = 'starting';
            
            sleep(2);
            $check = shell_exec('pgrep ollama');
            $_SESSION['ollama_status'] = $check ? 'running' : 'failed';
        }
    }
    
    if (isset($_POST['clear_history'])) {
        $_SESSION['chat_history'] = [];
    }
    
    if (isset($_POST['reset_config'])) {
        unset($_SESSION['api_key']);
        unset($_SESSION['provider']);
        unset($_SESSION['model']);
        unset($_SESSION['base_url']);
        if (defined('DEMO_MODE') && DEMO_MODE) {
            unset($_SESSION['general_settings']);
        }
    }

    header("Location: " . $_SERVER['PHP_SELF']);
    exit;
}

function getSettings() {
    if (defined('DEMO_MODE') && DEMO_MODE) {
        return $_SESSION['general_settings'] ?? [];
    }
    $file = 'data/general_settings.json';
    if (file_exists($file)) {
        return json_decode(file_get_contents($file), true);
    }
    return [];
}

function saveSettings($settings) {
    if (defined('DEMO_MODE') && DEMO_MODE) {
        $_SESSION['general_settings'] = $settings;
        return;
    }
    $file = 'data/general_settings.json';
    file_put_contents($file, json_encode($settings, JSON_PRETTY_PRINT));
}

function callProviderAPI($provider, $model, $api_key, $base_url = '') {
    global $_SESSION;
    $history_subset = array_slice($_SESSION['chat_history'], -10);
    
    switch ($provider) {
        case 'openai':
            return callOpenAIAPI($model, $api_key, $history_subset);
        case 'ollama':
            return callOllamaAPI($model, $base_url, $history_subset);
        case 'gemini':
            return callGeminiAPI($model, $api_key, $history_subset);
        case 'anthropic':
            return callAnthropicAPI($model, $api_key, $history_subset);
        default:
            return ['success' => false, 'error' => "Unknown provider: $provider"];
    }
}

function getOpenAIModels($api_key) {
    $ch = curl_init('https://api.openai.com/v1/models');
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_HTTPHEADER, [
        'Authorization: Bearer ' . $api_key
    ]);
    
    $response = curl_exec($ch);
    $http_status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($http_status === 200) {
        $data = json_decode($response, true);
        $models = array_filter(array_map(function($m) {
            return str_starts_with($m['id'], 'gpt-') ? $m['id'] : null;
        }, $data['data']));
        return ['success' => true, 'models' => array_values(array_unique($models))];
    }
    
    $error = json_decode($response, true)['error']['message'] ?? 'Unknown error';
    return ['success' => false, 'error' => "HTTP $http_status: $error"];
}

function getGeminiModels($api_key) {
    $ch = curl_init("https://generativelanguage.googleapis.com/v1beta/models?key=$api_key");
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    
    $response = curl_exec($ch);
    $http_status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($http_status === 200) {
        $data = json_decode($response, true);
        $models = array_filter(array_map(function($m) {
            if (in_array('generateContent', $m['supportedGenerationMethods'] ?? []) &&
                str_starts_with($m['name'], 'models/gemini-')) {
                return str_replace('models/', '', $m['name']);
            }
            return null;
        }, $data['models'] ?? []));
        return ['success' => true, 'models' => array_values($models)];
    }
    
    $error = json_decode($response, true)['error']['message'] ?? 'Unknown error';
    return ['success' => false, 'error' => "HTTP $http_status: $error"];
}

function getAnthropicModels($api_key) {
    $ch = curl_init('https://api.anthropic.com/v1/models');
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_HTTPHEADER, [
        'X-API-Key: ' . $api_key,
        'anthropic-version: 2023-06-01'
    ]);
    
    $response = curl_exec($ch);
    $http_status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($http_status === 200) {
        $data = json_decode($response, true);
        $models = array_filter(array_map(function($m) {
            return strpos($m['id'], 'claude') !== false ? $m['id'] : null;
        }, $data['data'] ?? []));
        return ['success' => true, 'models' => array_values($models)];
    }
    
    $error = json_decode($response, true)['error']['message'] ?? 'Unknown error';
    return ['success' => false, 'error' => "HTTP $http_status: $error"];
}

function callOpenAIAPI($model, $api_key, $history) {
    $endpoint = "https://api.openai.com/v1/chat/completions";
    
    $messages = [];
    $messages[] = ['role' => 'system', 'content' => 'You are a helpful assistant.'];
    
    foreach ($history as $message) {
        $messages[] = $message;
    }
    
    $data = [
        'model' => $model,
        'messages' => $messages,
        'temperature' => 0.7,
        'max_tokens' => 800
    ];
    
    $ch = curl_init($endpoint);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_POST, true);
    curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($data));
    curl_setopt($ch, CURLOPT_HTTPHEADER, [
        'Content-Type: application/json',
        'Authorization: Bearer ' . $api_key
    ]);
    
    $response = curl_exec($ch);
    $http_status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    
    if ($http_status === 200) {
        $result = json_decode($response, true);
        if (isset($result['choices'][0]['message']['content'])) {
            return [
                'success' => true,
                'content' => $result['choices'][0]['message']['content']
            ];
        } else {
            return [
                'success' => false,
                'error' => "Unexpected API response format."
            ];
        }
    } else {
        $error_info = json_decode($response, true);
        return [
            'success' => false,
            'error' => "HTTP $http_status: " . 
                (isset($error_info['error']['message']) ? $error_info['error']['message'] : "Unknown error")
        ];
    }
}

function callOllamaAPI($model, $base_url, $history) {
    $endpoint = !empty($base_url) ? rtrim($base_url, '/') . '/api/chat' : 'http://localhost:11434/api/chat';
    
    $messages = [];
    foreach ($history as $message) {
        $messages[] = $message;
    }
    
    $data = [
        'model' => $model,
        'messages' => $messages,
        'stream' => false
    ];
    
    $ch = curl_init($endpoint);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_POST, true);
    curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($data));
    curl_setopt($ch, CURLOPT_HTTPHEADER, [
        'Content-Type: application/json'
    ]);
    
    $response = curl_exec($ch);
    $http_status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    
    if ($http_status === 200) {
        $result = json_decode($response, true);
        if (isset($result['message']['content'])) {
            return [
                'success' => true,
                'content' => $result['message']['content']
            ];
        } else {
            return [
                'success' => false,
                'error' => "Unexpected Ollama API response format."
            ];
        }
    } else {
        $error_info = json_decode($response, true);
        return [
            'success' => false,
            'error' => "HTTP $http_status: " . 
                (isset($error_info['error']) ? $error_info['error'] : "Unknown error connecting to Ollama")
        ];
    }
}

function callGeminiAPI($model, $api_key, $history) {
    $endpoint = "https://generativelanguage.googleapis.com/v1beta/models/$model:generateContent?key=$api_key";
    
    $contents = [];
    
    $contents[] = [
        'role' => 'user',
        'parts' => [
            ['text' => 'You are a helpful assistant.']
        ]
    ];
    
    if (count($history) > 0 && $history[0]['role'] === 'user') {
        $contents[] = [
            'role' => 'model',
            'parts' => [
                ['text' => 'I\'m a helpful assistant. How can I help you today?']
            ]
        ];
    }
    
    foreach ($history as $message) {
        $role = $message['role'] === 'assistant' ? 'model' : 'user';
        $contents[] = [
            'role' => $role,
            'parts' => [
                ['text' => $message['content']]
            ]
        ];
    }
    
    $data = [
        'contents' => $contents,
        'generationConfig' => [
            'temperature' => 0.7,
            'maxOutputTokens' => 800
        ]
    ];
    
    $ch = curl_init($endpoint);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_POST, true);
    curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($data));
    curl_setopt($ch, CURLOPT_HTTPHEADER, [
        'Content-Type: application/json'
    ]);
    
    $response = curl_exec($ch);
    $http_status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    
    if ($http_status === 200) {
        $result = json_decode($response, true);
        if (isset($result['candidates'][0]['content']['parts'][0]['text'])) {
            return [
                'success' => true,
                'content' => $result['candidates'][0]['content']['parts'][0]['text']
            ];
        } else {
            return [
                'success' => false,
                'error' => "Unexpected Gemini API response format."
            ];
        }
    } else {
        $error_info = json_decode($response, true);
        return [
            'success' => false,
            'error' => "HTTP $http_status: " . 
                (isset($error_info['error']['message']) ? $error_info['error']['message'] : "Unknown error")
        ];
    }
}

function callAnthropicAPI($model, $api_key, $history) {
    $endpoint = "https://api.anthropic.com/v1/messages";
    
    $messages = [];
    foreach ($history as $message) {
        $messages[] = [
            'role' => $message['role'],
            'content' => $message['content']
        ];
    }
    
    $data = [
        'model' => $model,
        'system' => 'You are a helpful assistant.',
        'messages' => $messages,
        'max_tokens' => 800
    ];
    
    $ch = curl_init($endpoint);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_POST, true);
    curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($data));
    curl_setopt($ch, CURLOPT_HTTPHEADER, [
        'Content-Type: application/json',
        'X-API-Key: ' . $api_key,
        'anthropic-version: 2023-06-01'
    ]);
    
    $response = curl_exec($ch);
    $http_status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    
    if ($http_status === 200) {
        $result = json_decode($response, true);
        if (isset($result['content'][0]['text'])) {
            return [
                'success' => true,
                'content' => $result['content'][0]['text']
            ];
        } else {
            return [
                'success' => false,
                'error' => "Unexpected Anthropic API response format."
            ];
        }
    } else {
        $error_info = json_decode($response, true);
        return [
            'success' => false,
            'error' => "HTTP $http_status: " . 
                (isset($error_info['error']['message']) ? $error_info['error']['message'] : "Unknown error")
        ];
    }
}

function h($text) {
    return htmlspecialchars($text, ENT_QUOTES, 'UTF-8');
}

function getOllamaModels($base_url = '') {
    $endpoint = !empty($base_url) ? rtrim($base_url, '/') . '/api/tags' : 'http://localhost:11434/api/tags';
    
    $ch = curl_init($endpoint);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_HTTPHEADER, [
        'Content-Type: application/json'
    ]);
    
    $response = curl_exec($ch);
    $http_status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    
    if ($http_status === 200) {
        $result = json_decode($response, true);
        if (isset($result['models'])) {
            // Extract just the model names
            $models = array_map(function($model) {
                return $model['name'];
            }, $result['models']);
            
            return [
                'success' => true,
                'models' => $models
            ];
        } else {
            return [
                'success' => false,
                'error' => "Unexpected Ollama API response format."
            ];
        }
    } else {
        return [
            'success' => false,
            'error' => "HTTP $http_status: Unable to fetch Ollama models"
        ];
    }
}
?>