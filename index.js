const { SimplePool } = require('nostr-tools/pool');
const { getPublicKey, finalizeEvent } = require('nostr-tools/pure');
const { nip19 } = require('nostr-tools');
const { encrypt: nip04Encrypt } = require('nostr-tools/nip04');
const { wrapEvent, unwrapEvent } = require('nostr-tools/nip17');
const { bytesToHex } = require('@noble/hashes/utils');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

// Check for dry run flag
const isDryRun = process.argv.includes('--dry-run') || process.argv.includes('--fetch');

// Configuration
const CONFIG = {
  nsec: process.env.NSEC,
  targetNpub: process.env.TARGET_NPUB,
  relays: process.env.RELAYS.split(',').map(r => r.trim()),
  message: process.env.MESSAGE,
  messagesPerMinute: parseInt(process.env.MESSAGES_PER_MINUTE) || 30,
  maxRetries: parseInt(process.env.MAX_RETRIES) || 3,
  stateFile: process.env.STATE_FILE || 'state.json',
  encryptionMethod: (process.env.ENCRYPTION_METHOD || 'nip17').toLowerCase(),
  dryRun: isDryRun
};

// Print configuration on startup
console.log('=== Configuration ===');
console.log('NSEC:', CONFIG.nsec ? `${CONFIG.nsec.substring(0, 10)}...` : 'NOT SET');
console.log('TARGET_NPUB:', CONFIG.targetNpub || 'NOT SET');
console.log('RELAYS:', CONFIG.relays.join(', '));
console.log('MESSAGE:', CONFIG.message ? `${CONFIG.message.substring(0, 50)}${CONFIG.message.length > 50 ? '...' : ''}` : 'NOT SET');
console.log('MESSAGES_PER_MINUTE:', CONFIG.messagesPerMinute);
console.log('MAX_RETRIES:', CONFIG.maxRetries);
console.log('STATE_FILE:', CONFIG.stateFile);
console.log('ENCRYPTION_METHOD:', CONFIG.encryptionMethod.toUpperCase(), CONFIG.encryptionMethod === 'nip17' ? '(recommended)' : '(legacy)');
console.log('DRY_RUN:', CONFIG.dryRun);
console.log('====================\n');

if (!CONFIG.targetNpub) {
  console.error('Please set TARGET_NPUB in .env file');
  process.exit(1);
}

// Only require NSEC if not in dry run mode
if (!CONFIG.dryRun && !CONFIG.nsec) {
  console.error('Please set NSEC in .env file (not required for --dry-run)');
  process.exit(1);
}

// Initialize relay pool
const pool = new SimplePool();

// Get private key from nsec (skip in dry run mode)
let privateKey; // Uint8Array
let privateKeyHex; // hex string for NIP-59
let publicKey;

if (!CONFIG.dryRun) {
  try {
    const { type, data } = nip19.decode(CONFIG.nsec);
    if (type !== 'nsec') throw new Error('Invalid nsec format');
    privateKey = data;
    privateKeyHex = bytesToHex(data);
  } catch (err) {
    console.error('Error decoding nsec:');
    console.error(err);
    process.exit(1);
  }

  publicKey = getPublicKey(privateKey);
  console.log('Bot public key:', publicKey);
}

// Get hex pubkey from npub
try {
  const { type, data } = nip19.decode(CONFIG.targetNpub);
  if (type !== 'npub') throw new Error('Invalid npub format');
  CONFIG.targetPubkey = data;
} catch (err) {
  console.error('Error decoding npub:');
  console.error(err);
  process.exit(1);
}

// Function to get followers
// Note: This searches for kind 3 (contact list) events that include the target pubkey
// in their 'p' tags, which indicates those authors follow the target
async function getFollowers() {
  console.log('Searching for followers...');
  console.log('Target pubkey:', CONFIG.targetPubkey);
  
  const followers = new Set();
  let eventCount = 0;
  
  try {
    // Use querySync to fetch recent kind 3 events and filter client-side
    // This is more reliable than tag filters which some relays don't support well
    console.log('Fetching recent contact lists from relays...');
    
    const events = await pool.querySync(
      CONFIG.relays,
      {
        kinds: [3],
        "#p": [CONFIG.targetPubkey]
      }
    );
    
    console.log(`Received ${events.length} contact list events`);
    console.log('Filtering for followers...');
    
    // Filter events to find those that include our target pubkey
    for (const event of events) {
      eventCount++;
      try {
        const includesTarget = event.tags.some(
          tag => tag[0] === 'p' && tag[1] === CONFIG.targetPubkey
        );
        
        if (includesTarget) {
          followers.add(event.pubkey);
          if (followers.size % 10 === 0) {
            process.stdout.write(`\rFound ${followers.size} followers...`);
          }
        }
      } catch (err) {
        console.error('Error processing event:');
        console.error(err);
      }
    }
    
    console.log(`\nProcessed ${eventCount} events, found ${followers.size} followers.`);
    return Array.from(followers);
  } catch (err) {
    console.error('Error in getFollowers:');
    console.error(err);
    throw err;
  }
}

// State management functions
function loadState() {
  try {
    if (fs.existsSync(CONFIG.stateFile)) {
      const data = fs.readFileSync(CONFIG.stateFile, 'utf8');
      return JSON.parse(data);
    }
  } catch (err) {
    console.error('Error loading state file:');
    console.error(err);
  }
  return {
    followers: [],
    sent: [],
    failed: [],
    pending: [],
    lastRun: null,
    targetNpub: CONFIG.targetNpub
  };
}

function saveState(state) {
  try {
    fs.writeFileSync(CONFIG.stateFile, JSON.stringify(state, null, 2));
  } catch (err) {
    console.error('Error saving state file:');
    console.error(err);
  }
}

// Throttler class
class Throttler {
  constructor(messagesPerMinute) {
    this.messagesPerMinute = messagesPerMinute;
    this.interval = 60000 / messagesPerMinute; // ms between messages
    this.lastMessageTime = 0;
  }

  async wait() {
    const now = Date.now();
    const timeSinceLastMessage = now - this.lastMessageTime;
    const timeToWait = Math.max(0, this.interval - timeSinceLastMessage);
    
    if (timeToWait > 0) {
      await new Promise(resolve => setTimeout(resolve, timeToWait));
    }
    
    this.lastMessageTime = Date.now();
  }
}

// Progress reporter
class ProgressReporter {
  constructor(total) {
    this.total = total;
    this.sent = 0;
    this.failed = 0;
    this.startTime = Date.now();
  }

  update(success) {
    if (success) {
      this.sent++;
    } else {
      this.failed++;
    }
    this.report();
  }

  report() {
    const processed = this.sent + this.failed;
    const percentage = ((processed / this.total) * 100).toFixed(1);
    const elapsed = Math.floor((Date.now() - this.startTime) / 1000);
    const rate = processed / (elapsed || 1);
    const remaining = this.total - processed;
    const eta = remaining > 0 ? Math.floor(remaining / rate) : 0;
    
    process.stdout.write(
      `\r[${percentage}%] Sent: ${this.sent} | Failed: ${this.failed} | ` +
      `Remaining: ${remaining} | ETA: ${this.formatTime(eta)}`
    );
  }

  formatTime(seconds) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    
    if (hours > 0) return `${hours}h ${minutes}m`;
    if (minutes > 0) return `${minutes}m ${secs}s`;
    return `${secs}s`;
  }

  finish() {
    console.log('\n');
  }
}

// Function to send direct message with timeout
async function sendDirectMessage(recipientPubkey, message, timeoutMs = 10000) {
  try {
    let eventToPublish;
    
    if (CONFIG.encryptionMethod === 'nip17') {
      // NIP-17: Gift-wrapped private DM with better privacy
      // wrapEvent(senderPrivateKey, recipient, message, conversationTitle?, replyTo?)
      const recipient = {
        publicKey: recipientPubkey,
        // relayUrl can be added if we want to specify a preferred relay
      };
      
      // Wrap the message (creates rumor, seal, and gift wrap)
      eventToPublish = wrapEvent(privateKey, recipient, message);
    } else {
      // NIP-04: Legacy encrypted DM (deprecated)
      const encryptedContent = await nip04Encrypt(privateKey, recipientPubkey, message);
      
      const eventTemplate = {
        kind: 4,
        created_at: Math.floor(Date.now() / 1000),
        tags: [['p', recipientPubkey]],
        content: encryptedContent
      };

      eventToPublish = finalizeEvent(eventTemplate, privateKey);
    }

    return new Promise((resolve) => {
      let resolved = false;
      
      const timeout = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          resolve(false);
        }
      }, timeoutMs);
      
      // Publish to all relays and resolve on first success
      Promise.any(pool.publish(CONFIG.relays, eventToPublish))
        .then(() => {
          if (!resolved) {
            resolved = true;
            clearTimeout(timeout);
            resolve(true);
          }
        })
        .catch(() => {
          if (!resolved) {
            resolved = true;
            clearTimeout(timeout);
            resolve(false);
          }
        });
    });
  } catch (err) {
    console.error('Error encrypting/wrapping message:');
    console.error(err);
    return false;
  }
}

// Main function
async function main() {
  try {
    // Dry run mode - just fetch and display follower count
    if (CONFIG.dryRun) {
      console.log('=== DRY RUN MODE ===');
      console.log(`Fetching followers of ${CONFIG.targetNpub}...`);
      const followers = await getFollowers();
      
      console.log('\n=== Follower Report ===');
      console.log(`Total followers: ${followers.length}`);
      
      if (followers.length > 0) {
        console.log('\nFirst 10 followers (pubkey preview):');
        followers.slice(0, 10).forEach((pubkey, index) => {
          console.log(`  ${index + 1}. ${pubkey.substring(0, 16)}...`);
        });
        
        if (followers.length > 10) {
          console.log(`  ... and ${followers.length - 10} more`);
        }
      }
      
      console.log('\nTo send messages, run without --dry-run flag');
      process.exit(0);
    }
    
    // Load existing state
    let state = loadState();
    
    // Check if we're resuming or starting fresh
    const isResume = state.targetNpub === CONFIG.targetNpub && 
                     (state.pending.length > 0 || state.failed.length > 0);
    
    if (isResume) {
      console.log('Resuming previous session...');
      console.log(`Previously sent: ${state.sent.length}`);
      console.log(`Failed attempts: ${state.failed.length}`);
      console.log(`Pending: ${state.pending.length}`);
    } else {
      console.log(`Fetching followers of ${CONFIG.targetNpub}...`);
      const followers = await getFollowers();
      console.log(`Found ${followers.length} followers`);

      if (followers.length === 0) {
        console.log('No followers found');
        process.exit(0);
      }

      // Initialize new state
      state = {
        followers: followers,
        sent: [],
        failed: [],
        pending: followers,
        lastRun: new Date().toISOString(),
        targetNpub: CONFIG.targetNpub,
        retryCount: {}
      };
      saveState(state);
    }

    // Prepare work queue: pending + failed (that haven't exceeded max retries)
    const workQueue = [
      ...state.pending,
      ...state.failed.filter(pubkey => {
        const retries = state.retryCount[pubkey] || 0;
        return retries < CONFIG.maxRetries;
      })
    ];

    if (workQueue.length === 0) {
      console.log('All messages have been sent or max retries reached!');
      console.log(`Total sent: ${state.sent.length}`);
      console.log(`Total failed: ${state.failed.length}`);
      process.exit(0);
    }

    console.log(`\nSending messages to ${workQueue.length} recipients...`);
    console.log(`Rate limit: ${CONFIG.messagesPerMinute} messages/minute\n`);

    const throttler = new Throttler(CONFIG.messagesPerMinute);
    const progress = new ProgressReporter(workQueue.length);

    for (const follower of workQueue) {
      try {
        // Wait for throttler
        await throttler.wait();
        
        // Send message
        const success = await sendDirectMessage(follower, CONFIG.message);
        
        // Update state
        if (success) {
          state.sent.push(follower);
          state.pending = state.pending.filter(p => p !== follower);
          state.failed = state.failed.filter(p => p !== follower);
          delete state.retryCount[follower];
        } else {
          if (!state.failed.includes(follower)) {
            state.failed.push(follower);
          }
          state.pending = state.pending.filter(p => p !== follower);
          state.retryCount[follower] = (state.retryCount[follower] || 0) + 1;
        }
        
        // Update progress
        progress.update(success);
        
        // Save state every 10 messages
        if ((state.sent.length + state.failed.length) % 10 === 0) {
          saveState(state);
        }
      } catch (err) {
        console.error(`\nError processing ${follower.substring(0, 8)}...:`);
        console.error(err);
        if (!state.failed.includes(follower)) {
          state.failed.push(follower);
        }
        state.pending = state.pending.filter(p => p !== follower);
        state.retryCount[follower] = (state.retryCount[follower] || 0) + 1;
        progress.update(false);
      }
    }

    progress.finish();
    
    // Final state save
    state.lastRun = new Date().toISOString();
    saveState(state);

    console.log('\n=== Final Report ===');
    console.log(`Total followers: ${state.followers.length}`);
    console.log(`Successfully sent: ${state.sent.length}`);
    console.log(`Failed: ${state.failed.length}`);
    console.log(`Pending: ${state.pending.length}`);
    
    if (state.failed.length > 0) {
      const retriable = state.failed.filter(pubkey => {
        const retries = state.retryCount[pubkey] || 0;
        return retries < CONFIG.maxRetries;
      });
      
      if (retriable.length > 0) {
        console.log(`\nYou can retry ${retriable.length} failed messages by running the script again.`);
      } else {
        console.log(`\nAll failed messages have reached max retry limit (${CONFIG.maxRetries}).`);
      }
    }

    process.exit(0);
  } catch (err) {
    console.error('Fatal error:');
    console.error(err);
    process.exit(1);
  }
}

// Run the script
main();
