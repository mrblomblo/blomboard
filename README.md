A simple startpage for your browser.

*If you are getting permission errors, do the following (depends on your setup, but works for me with Apache on Arch):

`$ sudo chmod 664 data/*`

`$ sudo chown http:http data`

`$ sudo chown http:http data/*`

**CURRENT ISSUES:**
- None that I am aware of

**SUGGESTIONS:**
- Make it so that if you arent focused on any form inputs, and if no popup/modal is showing, then if you start typing, it automatically brings you to the top of the page and focuses on the search input (should be a toggleable option in the settings)