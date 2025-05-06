document.addEventListener('DOMContentLoaded', () => {
    function setNativeBrowserFavicon() {
        const faviconElement = document.getElementById('dynamic-favicon');
        const browserInfo = getBrowserInfo();
        
        let faviconUrl = "/startpage/favicon.ico"; // Default fallback
        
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
    
    setNativeBrowserFavicon();
});