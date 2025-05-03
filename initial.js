/**
 * Handle browser-specific favicon functionality
 */
document.addEventListener('DOMContentLoaded', () => {
    /**
     * Sets the favicon to match the browser's native favicon for the new tab page
     */
    function setNativeBrowserFavicon() {
        const faviconElement = document.getElementById('dynamic-favicon');
        const browserInfo = getBrowserInfo();
        
        let faviconUrl = "/startpage/favicon.ico"; // Default fallback
        
        // Set browser-specific favicon URLs
        switch (browserInfo.name) {
            case 'Chrome':
            case 'Chromium':
                faviconUrl = "chrome://favicon/size/64@1x/chrome://new-tab-page/";
                break;
            case 'Firefox':
                faviconUrl = "chrome://branding/content/icon32.png";
                break;
            case 'Edge':
                faviconUrl = "edge://favicon/size/64@1x/edge://new-tab-page/";
                break;
            case 'Opera':
                faviconUrl = "chrome://favicon/size/64@1x/opera://startpage/";
                break;
        }
        
        try {
            faviconElement.href = faviconUrl;
            console.log("Set favicon to:", faviconUrl);
        } catch (error) {
            console.error("Error setting favicon:", error);
            faviconElement.href = "/startpage/favicon.ico"; // Fallback on error
        }
    }
    
    /**
     * Detects the current browser based on user agent
     * @returns {Object} Object containing browser name and userAgent
     */
    function getBrowserInfo() {
        const userAgent = navigator.userAgent.toLowerCase();
        let name = "Unknown";
        
        if (userAgent.includes("edge") || userAgent.includes("edg/")) {
            name = "Edge";
        } else if (userAgent.includes("firefox")) {
            name = "Firefox";
        } else if (userAgent.includes("chrome")) {
            name = "Chrome";
        } else if (userAgent.includes("opera") || userAgent.includes("opr/")) {
            name = "Opera";
        } else if (userAgent.includes("trident") || userAgent.includes("msie")) {
            name = "IE";
        } else if (userAgent.includes("chromium")) {
            name = "Chromium";
        }
        
        return { name, userAgent };
    }
    
    // Initialize favicon when DOM is loaded
    setNativeBrowserFavicon();
});