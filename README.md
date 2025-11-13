# Nostr DM Bot

A Node.js bot that fetches followers from a Nostr npub and sends them direct messages via specified relays.

## Features

- **NIP-17 Encryption**: Modern gift-wrapped private messages with hidden metadata (recommended)
- **NIP-04 Support**: Legacy encryption method for compatibility (deprecated)
- **Throttling**: Configurable rate limiting to avoid overwhelming relays
- **Progress Reporting**: Real-time progress updates with ETA
- **State Management**: Automatic saving of progress to resume interrupted sessions
- **Retry Logic**: Automatic retry of failed messages with configurable max attempts
- **Graceful Recovery**: Can be stopped and resumed without losing progress

## Installation

```bash
npm install
```

## Configuration

1. Copy the example environment file:
```bash
cp .env.example .env
```

2. Edit the `.env` file with your settings:

```env
# Your private key in nsec format
NSEC="nsec1..."

# The npub you want to fetch followers for
TARGET_NPUB="npub1..."

# Comma-separated list of relays to use
RELAYS="wss://relay.damus.io,wss://nostr-pub.wellorder.net,wss://relay.nostr.band"

# The message you want to send
MESSAGE="Hello! This is a test message from your friendly Nostr bot."

# Rate limiting: messages per minute (default: 30)
MESSAGES_PER_MINUTE=30

# Maximum retry attempts for failed messages (default: 3)
MAX_RETRIES=3

# State file location (default: state.json)
STATE_FILE="state.json"

# Encryption method: nip04 (deprecated) or nip17 (recommended, default: nip17)
# NIP-17 provides better privacy with gift-wrapped messages and hidden metadata
ENCRYPTION_METHOD="nip17"
```

### Encryption Methods

**NIP-17 (Recommended - Default)** ✅:
- ✅ **Hidden metadata** - sender, receiver, and timestamp are concealed
- ✅ **Gift-wrapped events** - uses ephemeral keys for maximum privacy
- ✅ **NIP-44 encryption** - latest encryption standard
- ✅ **Better security** - prevents metadata analysis
- ✅ **Fully tested** - end-to-end encryption verified

**NIP-04 (Legacy)**:
- ⚠️ Visible metadata (sender, receiver, timestamp)
- ⚠️ Older encryption standard
- ✅ Compatible with older Nostr clients
- ✅ Still encrypted end-to-end

To use NIP-04 for compatibility, set:
```env
ENCRYPTION_METHOD="nip04"
```

## Usage

### Dry Run (Fetch Follower Count)

Before sending any messages, you can preview the follower count:

```bash
node index.js --dry-run
# or
node index.js --fetch
```

This will:
- Fetch all followers from the specified npub
- Display the total count
- Show a preview of the first 10 followers
- Exit without sending any messages
- **Does not require NSEC** (private key)

Example output:
```
=== DRY RUN MODE ===
Fetching followers of npub1...
Connected to wss://relay.damus.io
Connected to wss://nostr-pub.wellorder.net

=== Follower Report ===
Total followers: 265

First 10 followers (pubkey preview):
  1. 3bf0c63fcb93...
  2. 82341f882b6e...
  3. 91cf9..a33d...
  ... and 255 more

To send messages, run without --dry-run flag
```

### First Run

```bash
node index.js
```

The script will:
1. Fetch all followers of the specified npub
2. Create a `state.json` file to track progress
3. Send messages at the configured rate
4. Display real-time progress with ETA

### Resuming After Interruption

Simply run the script again:

```bash
node index.js
```

The script will automatically:
- Load the previous state
- Skip already-sent messages
- Retry failed messages (up to MAX_RETRIES)
- Continue from where it left off

### Progress Display

During execution, you'll see:
```
[45.2%] Sent: 120 | Failed: 5 | Remaining: 140 | ETA: 4m 30s
```

### Final Report

After completion:
```
=== Final Report ===
Total followers: 265
Successfully sent: 260
Failed: 5
Pending: 0

You can retry 5 failed messages by running the script again.
```

## State File

The `state.json` file tracks:
- **followers**: List of all followers
- **sent**: Successfully sent messages
- **failed**: Failed messages
- **pending**: Messages not yet attempted
- **retryCount**: Number of retry attempts per recipient
- **lastRun**: Timestamp of last execution

### Resetting State

To start fresh with a new target or message:
1. Delete or rename `state.json`
2. Update `.env` with new settings
3. Run the script

## Rate Limiting

The throttler ensures messages are sent at a consistent rate:
- Default: 30 messages/minute (1 every 2 seconds)
- Adjustable via `MESSAGES_PER_MINUTE`
- Prevents relay rate limiting issues

## Error Handling

- Failed messages are automatically tracked
- Retries happen on subsequent runs
- Max retries prevent infinite loops
- State is saved every 10 messages to prevent data loss

## Security Notes

⚠️ **Important Security Practices**:
- Never share your `nsec` private key
- Keep `.env` file out of version control
- Use environment-specific `.env` files
- Consider using a dedicated bot account

## Troubleshooting

### No followers found
- Verify the npub is correct
- Check that relays are accessible
- Ensure the target account has followers

### Messages failing
- Check relay connectivity
- Verify nsec is valid
- Try reducing `MESSAGES_PER_MINUTE`
- Check relay rate limits

### State file corruption
- Delete `state.json` to start fresh
- Backup state file before major changes

## Web-Based Application

A browser-based interface is available for non-technical users to run the bot without installing Node.js.

### Live Demo

Visit: **[Your GitHub Pages URL]** (after deployment)

### Files

- **`index.html`** - Main application for sending DMs to followers
- **`test.html`** - Test suite for verifying functionality

### Main Application Features (`index.html`)

- ✅ **No installation required** - runs entirely in the browser
- ✅ **Secure** - your private key never leaves your browser
- ✅ **Fetch followers** - preview follower count before sending
- ✅ **Both encryption methods** - NIP-04 and NIP-17 support
- ✅ **Rate limiting** - configurable messages per minute
- ✅ **Pause/Resume** - control campaign execution
- ✅ **Progress tracking** - real-time stats and progress bar
- ✅ **State persistence** - automatically saves progress to browser
- ✅ **Retry logic** - tracks failed messages for retry
- ✅ **Real-time logging** - color-coded activity logs

### Test Suite Features (`test.html`)

- ✅ Tests both NIP-04 and NIP-17 encryption methods
- ✅ Generates test accounts automatically
- ✅ Real-time log output with color-coded results
- ✅ Displays test account credentials (NSEC/NPUB)
- ✅ Visual summary of test results

### Deploying to GitHub Pages

1. Push this repository to GitHub
2. Go to repository Settings → Pages
3. Set Source to "Deploy from a branch"
4. Select branch: `main` (or `master`)
5. Select folder: `/ (root)`
6. Click Save

The application will be available at:
- Main app: `https://[username].github.io/[repo-name]/`
- Test suite: `https://[username].github.io/[repo-name]/test.html`

### Running Locally

Simply open `index.html` or `test.html` in a modern web browser (Chrome, Firefox, Safari, Edge).

No server required - the pages use ES modules to load dependencies directly from CDN.

### Usage Guide (Web App)

1. **Enter Configuration**
   - Your NSEC (private key) - never leaves your browser
   - Target NPUB (account whose followers you want to message)
   - Your message
   - Encryption method (NIP-17 recommended)
   - Rate limit (messages per minute)
   - Relays to use

2. **Fetch Followers (Preview)**
   - Click "Fetch Followers" to see how many followers will receive messages
   - No messages are sent in this step
   - Review the follower count and first 10 followers

3. **Start Campaign**
   - Click "Start Sending Messages" to begin
   - Monitor real-time progress with stats and logs
   - Pause/Resume as needed
   - Stop at any time

4. **State Management**
   - Progress is automatically saved to browser localStorage
   - If you close the browser, you can resume where you left off
   - Click "Reset" to start fresh with a new campaign

### Security Notes (Web App)

- ✅ Your NSEC private key **never leaves your browser**
- ✅ All encryption happens client-side
- ✅ No data is sent to any server except Nostr relays
- ✅ State is saved only in your browser's localStorage
- ⚠️ Use a dedicated browser profile or incognito mode for extra security
- ⚠️ Clear browser data after use if on a shared computer

## License

ISC
