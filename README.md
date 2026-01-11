# A simple startpage for your browser.

<img width="1920" alt="image" src="https://github.com/user-attachments/assets/1ea09284-8b52-4e6c-b58e-080c2634bfeb" />

Not my proudest work, but someone might find a good use for it. I personally use this daily without issue, and have done so since the summer of '25.

**Just a heads up:**
1. The styling is a bit opinionated.
2. Pretty much all the code is AI-generated.

### Troubleshooting
If you run into permissions errors, try running the commands below. It depends on your setup, but this works for me (using Apache on Arch):

```bash
chmod 664 data/*
chown http:http data
chown http:http data/*
```

### Current Issues
- **Layout width:** When a category has many bookmarks, the site content gets undesirably wide.
- **Timezone:** You currently need to manually set your timezone in [script.js](https://github.com/mrblomblo/browser-start-page/blob/main/script.js#L7).

### Todo
- [ ] Add the ability to manually sort bookmarks & categories
- [ ] Add the ability to hide specific bookmark categories
- [ ] Add automatic timezone recognition (or add a setting)
