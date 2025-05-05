function updateFormFields() {
    const provider = document.getElementById('provider').value;
    const apiKeyGroup = document.getElementById('api_key_group');
    const baseUrlGroup = document.getElementById('base_url_group');
    const apiKeyInput = document.getElementById('api_key');
    const baseUrlInput = document.getElementById('base_url');
    const modelSelect = document.getElementById('model');
    const submitButton = document.getElementById('submit_config');
    const ollamaInstructions = document.getElementById('ollama-instructions');

    if (provider === 'ollama') {
        ollamaInstructions.style.display = 'block';
    } else {
        ollamaInstructions.style.display = 'none';
    }

    modelSelect.innerHTML = '<option>Loading models...</option>';
    modelSelect.disabled = true;
    submitButton.disabled = true;

    if (provider === 'ollama') {
        apiKeyGroup.style.display = 'none';
        baseUrlGroup.style.display = 'block';
        apiKeyInput.required = false;
        baseUrlInput.required = true;

        apiKeyInput.value = '';
        baseUrlInput.value = providerCredentials.ollama.baseUrl;
    } else {
        apiKeyGroup.style.display = 'block';
        baseUrlGroup.style.display = 'none';
        apiKeyInput.required = true;
        baseUrlInput.required = false;

        apiKeyInput.value = providerCredentials[provider].apiKey;
        baseUrlInput.value = '';
    }

    checkModelAvailability();
}

function checkModelAvailability() {
    const provider = document.getElementById('provider').value;
    const apiKey = document.getElementById('api_key').value;
    const baseUrl = document.getElementById('base_url').value;
    const modelSelect = document.getElementById('model');
    const submitButton = document.getElementById('submit_config');

    if (provider === 'ollama') {
        providerCredentials.ollama.baseUrl = baseUrl;
    } else {
        providerCredentials[provider].apiKey = apiKey;
    }

    if (provider === 'ollama') {
        if (baseUrl.trim() === '') {
            modelSelect.innerHTML = '<option value="">Please enter a valid URL</option>';
            modelSelect.disabled = true;
            submitButton.disabled = true;
            return;
        }
    } 
    else if (apiKey.trim() === '') {
        modelSelect.innerHTML = '<option value="">Please enter API key first</option>';
        modelSelect.disabled = true;
        submitButton.disabled = true;
        return;
    }

    fetchModels();
}

function fetchModels() {
    const provider = document.getElementById('provider').value;
    const apiKey = document.getElementById('api_key').value;
    const baseUrl = document.getElementById('base_url').value;
    const modelSelect = document.getElementById('model');
    const submitButton = document.getElementById('submit_config');
                    
    modelSelect.innerHTML = '<option>Loading models...</option>';
    modelSelect.disabled = true;
    submitButton.disabled = true;
                    
    const formData = new FormData();
    formData.append('provider', provider);
    if (provider !== 'ollama') formData.append('api_key', apiKey);
    if (provider === 'ollama') formData.append('base_url', baseUrl);
                    
    fetch('ai_inference.php?fetch_models=1', {
        method: 'POST',
        body: formData
    })
    .then(response => response.json())
    .then(data => {
        modelSelect.innerHTML = '';
        if (data.success && data.models.length > 0) {
            data.models.forEach(model => {
                const option = new Option(model, model);
                modelSelect.add(option);
            });
            if (selectedModels[provider]) {
                for (let i = 0; i < modelSelect.options.length; i++) {
                    if (modelSelect.options[i].value === selectedModels[provider]) {
                        modelSelect.selectedIndex = i;
                        break;
                    }
                }
            }
            modelSelect.disabled = false;
            submitButton.disabled = false;
        } else {
            const error = data.error || 'No models available';
            modelSelect.add(new Option(`Error: ${error}`, ''));
            modelSelect.disabled = true;
            submitButton.disabled = true;
        }
    })
    .catch(() => {
        modelSelect.innerHTML = '';
        modelSelect.add(new Option('Failed to fetch models', ''));
        modelSelect.disabled = true;
        submitButton.disabled = true;
    });
}

function copyToClipboard(elementId) {
    const element = document.getElementById(elementId);
    const text = element.textContent;
    navigator.clipboard.writeText(text).then(() => {
        const btn = element.nextElementSibling;
        btn.textContent = 'Copied!';
        setTimeout(() => {
            btn.textContent = 'Copy';
        }, 2000);
    });
}

function checkOllamaStatus() {
    const baseUrl = document.getElementById('base_url').value || 'http://localhost:11434';
    const statusIndicator = document.getElementById('ollama-status-indicator');
    const statusText = document.getElementById('ollama-status-text');
    statusIndicator.className = 'status-indicator status-unknown';
    statusText.textContent = 'Status: Checking...';
    fetch(`${baseUrl}/api/tags`, {
        method: 'GET',
        headers: {
            'Content-Type': 'application/json'
        }
    })
    .then(response => {
        if (response.ok) {
            statusIndicator.className = 'status-indicator status-running';
            statusText.textContent = 'Status: Running';
        } else {
            statusIndicator.className = 'status-indicator status-stopped';
            statusText.textContent = 'Status: Not Running';
        }
    })
    .catch(() => {
        statusIndicator.className = 'status-indicator status-stopped';
        statusText.textContent = 'Status: Not Running';
    });
}

function checkProviderSelection() {
    const providerSelect = document.getElementById('provider');
    const ollamaInstructions = document.getElementById('ollama-instructions');
    const anthropicInstructions = document.getElementById('anthropic-instructions');
    const openaiInstructions = document.getElementById('openai-instructions');
    const geminiInstructions = document.getElementById('gemini-instructions');

    if (providerSelect.value === 'ollama') {
        ollamaInstructions.style.display = 'block';
        checkOllamaStatus();
    } else {
        ollamaInstructions.style.display = 'none';
    }

    if (providerSelect.value === 'anthropic') {
        anthropicInstructions.style.display = 'block';
    } else {
        anthropicInstructions.style.display = 'none';
    }

    if (providerSelect.value === 'openai') {
        openaiInstructions.style.display = 'block';
    } else {
        openaiInstructions.style.display = 'none';
    }

    if (providerSelect.value === 'gemini') {
        geminiInstructions.style.display = 'block';
    } else {
        geminiInstructions.style.display = 'none';
    }
}

document.addEventListener('DOMContentLoaded', function() {
    document.getElementById('provider').addEventListener('change', checkProviderSelection);

    if (document.getElementById('provider').value === 'ollama') {
        checkOllamaStatus();
    }
    updateFormFields();
    checkProviderSelection();

    document.getElementById('api_key')?.addEventListener('input', debounce(checkModelAvailability, 500));
    document.getElementById('base_url')?.addEventListener('input', debounce(checkModelAvailability, 500));
});

function debounce(func, timeout = 300){
    let timer;
    return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => { func.apply(this, args); }, timeout);
    };
}