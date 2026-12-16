# Picture-in-Picture Chrome Extension

A simple Chrome Extension to demonstrate the [Picture-in-Picture Web API](https://wicg.github.io/picture-in-picture/) in Chrome.

This is a fork of [GoogleChromeLabs/picture-in-picture-chrome-extension](https://github.com/GoogleChromeLabs/picture-in-picture-chrome-extension) that adds subtitles, playback controls and subtitle styling to the Picture-in-Picture window on Disney+ and Netflix. The original extension is on the Chrome Web Store at https://chrome.google.com/webstore/detail/hkgfoiooedgoejojocmhlaklaeopbecg

<img src="https://raw.githubusercontent.com/beaufortfrancois/picture-in-picture-chrome-extension/master/screenshot.png">

## Subtitles in Picture-in-Picture

Disney+ and Netflix draw subtitles as page elements on top of the video, so the ordinary Picture-in-Picture window shows none. On those two sites this fork opens a [Document Picture-in-Picture](https://developer.chrome.com/docs/web-platform/document-picture-in-picture) window instead, moves the video into it and draws the page's subtitle text over it. Closing the window puts the video back in the page. Every other site works as in the original extension.

| Disney+ | Netflix |
| --- | --- |
| <img src="docs/screenshots/disney-subtitles.png" alt="Disney+ video in a Picture-in-Picture window with its subtitles"> | <img src="docs/screenshots/netflix-controls.png" alt="Netflix video in a Picture-in-Picture window with subtitles and playback controls"> |

### Playback controls

A tab on the bottom edge of the window slides the controls up:

- seek bar with the current time and the time left (click the time left to see the total length)
- back and forward 10 seconds
- play and pause, also by clicking the picture
- volume, with a slider that unfolds from the speaker button
- a button that folds the controls away again

With the window focused, `Space` plays and pauses and the left and right arrow keys skip 10 seconds.

<img src="docs/screenshots/disney-controls.png" alt="Playback controls over a Disney+ video in the Picture-in-Picture window">

### Subtitle style

The subtitles button opens a panel for restyling the subtitles. Choices are saved and reused on both sites.

| Tab | Settings |
| --- | --- |
| Text | font, weight, size, colour |
| Background | colour, opacity |
| Layout | position (top or bottom), alignment |

<img src="docs/screenshots/subtitle-style-panel.png" alt="Subtitle style panel in the Picture-in-Picture window">

### Limits

- Subtitles that a site draws as images (some languages on Netflix) cannot be carried over.
- On Netflix the video jumps when the seek bar is released, not while it is dragged.
- The subtitle and seek bar lookups depend on how each site builds its page, so a site redesign can break them.

## Installation

1. Download or clone this repository.
2. Open `chrome://extensions` and turn on Developer mode.
3. Click "Load unpacked" and pick the `src` folder.

## Configuration

The keyboard shortcut (defaults to `Alt-P`) can be changed on the
Chrome Extension Shortcuts settings page:
chrome://extensions/shortcuts
