const { SimplePool } = require('nostr-tools/pool');
const { generateSecretKey, getPublicKey, finalizeEvent } = require('nostr-tools/pure');
const { nip19 } = require('nostr-tools');
const { encrypt, decrypt } = require('nostr-tools/nip04');
const { wrapEvent, unwrapEvent } = require('nostr-tools/nip17');
const { bytesToHex } = require('@noble/hashes/utils');

// Test configuration
const TEST_RELAYS = [
  'wss://relay.damus.io',
  'wss://nostr-pub.wellorder.net',
  'wss://relay.nostr.band'
];

const TEST_MESSAGE_NIP04 = 'This is a NIP-04 encrypted test message from nostr-dm-bot!';
const TEST_MESSAGE_NIP17 = 'This is a NIP-17 gift-wrapped test message from nostr-dm-bot!';

console.log('=== Nostr DM Bot - Unified Test Suite ===\n');

// Step 1: Generate two accounts
console.log('Step 1: Generating test accounts...');
const senderSk = generateSecretKey();
const senderPk = getPublicKey(senderSk);
const senderNsec = nip19.nsecEncode(senderSk);
const senderNpub = nip19.npubEncode(senderPk);

const followerSk = generateSecretKey();
const followerPk = getPublicKey(followerSk);
const followerNsec = nip19.nsecEncode(followerSk);
const followerNpub = nip19.npubEncode(followerPk);

console.log('✓ Sender account created');
console.log('  NSEC:', senderNsec);
console.log('  NPUB:', senderNpub);
console.log('  Pubkey:', senderPk);
console.log('✓ Follower account created');
console.log('  NSEC:', followerNsec);
console.log('  NPUB:', followerNpub);
console.log('  Pubkey:', followerPk);
console.log();

// Initialize pool
const pool = new SimplePool();

// Step 2: Create and publish a contact list where follower follows sender
async function publishContactList() {
  console.log('Step 2: Publishing contact list (follower follows sender)...');
  
  const contactListEvent = {
    kind: 3,
    created_at: Math.floor(Date.now() / 1000),
    tags: [
      ['p', senderPk, '', 'Test follow']
    ],
    content: ''
  };

  const signedEvent = finalizeEvent(contactListEvent, followerSk);
  
  try {
    const results = await Promise.allSettled(pool.publish(TEST_RELAYS, signedEvent));
    const successful = results.filter(r => r.status === 'fulfilled').length;
    console.log(`✓ Contact list published to ${successful}/${TEST_RELAYS.length} relays`);
    console.log('  Event ID:', signedEvent.id);
    return true;
  } catch (err) {
    console.error('✗ Failed to publish contact list:');
    console.error(err);
    return false;
  }
}

// Step 3: Wait and verify the follower appears
async function verifyFollower() {
  console.log('\nStep 3: Verifying follower appears in query...');
  console.log('Waiting 3 seconds for relay propagation...');
  await new Promise(resolve => setTimeout(resolve, 3000));
  
  try {
    const events = await pool.querySync(
      TEST_RELAYS,
      {
        kinds: [3],
        '#p': [senderPk]
      }
    );
    
    console.log(`✓ Received ${events.length} contact list events`);
    
    const followerFound = events.some(event => event.pubkey === followerPk);
    
    if (followerFound) {
      console.log('✓ Follower found in contact lists!');
      return true;
    } else {
      console.log('✗ Follower NOT found in contact lists');
      console.log('  This might be due to relay delays or filter support');
      console.log('  Continuing with test anyway...');
      return false;
    }
  } catch (err) {
    console.error('✗ Error querying for followers:');
    console.error(err);
    return false;
  }
}

// ===== NIP-04 Tests =====

// Step 4a: Send a NIP-04 DM from sender to follower
async function sendNip04DirectMessage() {
  console.log('\n=== NIP-04 Test (Legacy Encrypted DMs) ===');
  console.log('\nStep 4a: Sending NIP-04 encrypted direct message...');
  
  try {
    // Encrypt the message using NIP-04
    const encryptedContent = await encrypt(senderSk, followerPk, TEST_MESSAGE_NIP04);
    console.log('✓ Message encrypted');
    
    const dmEvent = {
      kind: 4,
      created_at: Math.floor(Date.now() / 1000),
      tags: [
        ['p', followerPk]
      ],
      content: encryptedContent
    };

    const signedEvent = finalizeEvent(dmEvent, senderSk);
    
    const results = await Promise.allSettled(pool.publish(TEST_RELAYS, signedEvent));
    const successful = results.filter(r => r.status === 'fulfilled').length;
    console.log(`✓ NIP-04 DM published to ${successful}/${TEST_RELAYS.length} relays`);
    console.log('  Event ID:', signedEvent.id);
    console.log('  Encrypted content length:', encryptedContent.length, 'chars');
    return signedEvent.id;
  } catch (err) {
    console.error('✗ Failed to send NIP-04 DM:');
    console.error(err);
    return null;
  }
}

// Step 5a: Verify the NIP-04 DM was received
async function verifyNip04DirectMessage(expectedEventId) {
  console.log('\nStep 5a: Verifying NIP-04 DM was received...');
  console.log('Waiting 3 seconds for relay propagation...');
  await new Promise(resolve => setTimeout(resolve, 3000));
  
  try {
    // Query for recent DMs from sender
    const events = await pool.querySync(
      TEST_RELAYS,
      {
        kinds: [4],
        authors: [senderPk],
        limit: 100
      }
    );
    
    console.log(`✓ Received ${events.length} NIP-04 DM events from sender`);
    
    // Find our specific DM
    const dmFound = events.find(event => event.id === expectedEventId);
    
    if (dmFound) {
      console.log('✓ NIP-04 DM found on relay!');
      console.log('  Event ID:', dmFound.id);
      console.log('  From:', dmFound.pubkey.substring(0, 16) + '...');
      const recipientTag = dmFound.tags.find(t => t[0] === 'p');
      if (recipientTag) {
        console.log('  To:', recipientTag[1].substring(0, 16) + '...');
      }
      console.log('  Encrypted content:', dmFound.content.substring(0, 50) + '...');
      
      // Verify it's to the right recipient
      const isToFollower = dmFound.tags.some(t => t[0] === 'p' && t[1] === followerPk);
      if (!isToFollower) {
        console.log('✗ DM found but not addressed to follower');
        return false;
      }
      
      // Try to decrypt the message
      try {
        const decryptedContent = await decrypt(followerSk, senderPk, dmFound.content);
        console.log('✓ Message decrypted successfully!');
        console.log('  Decrypted content:', decryptedContent);
        
        if (decryptedContent === TEST_MESSAGE_NIP04) {
          console.log('✓ Decrypted message matches original!');
          return true;
        } else {
          console.log('✗ Decrypted message does not match original');
          console.log('  Expected:', TEST_MESSAGE_NIP04);
          console.log('  Got:', decryptedContent);
          return false;
        }
      } catch (err) {
        console.error('✗ Failed to decrypt message:');
        console.error(err);
        return false;
      }
    } else {
      console.log('✗ NIP-04 DM not found in query results');
      return false;
    }
  } catch (err) {
    console.error('✗ Error verifying NIP-04 DM:');
    console.error(err);
    return false;
  }
}

// ===== NIP-17 Tests =====

// Step 4b: Send a NIP-17 gift-wrapped DM
async function sendNip17DirectMessage() {
  console.log('\n=== NIP-17 Test (Gift-Wrapped DMs) ===');
  console.log('\nStep 4b: Sending NIP-17 gift-wrapped DM...');
  
  try {
    console.log('✓ Preparing message');
    console.log('  Content:', TEST_MESSAGE_NIP17);
    
    // Create recipient object
    const recipient = {
      publicKey: followerPk,
      relayUrl: TEST_RELAYS[0] // Optional: specify preferred relay
    };
    
    // Wrap the message (creates rumor, seal, and gift wrap)
    const giftWrap = wrapEvent(senderSk, recipient, TEST_MESSAGE_NIP17);
    
    console.log('✓ Gift-wrapped event created');
    console.log('  Kind:', giftWrap.kind, '(gift wrap)');
    console.log('  Pubkey:', giftWrap.pubkey.substring(0, 16) + '... (ephemeral)');
    console.log('  Tags:', giftWrap.tags);
    
    const results = await Promise.allSettled(pool.publish(TEST_RELAYS, giftWrap));
    const successful = results.filter(r => r.status === 'fulfilled').length;
    console.log(`✓ Gift wrap published to ${successful}/${TEST_RELAYS.length} relays`);
    console.log('  Event ID:', giftWrap.id);
    
    return giftWrap.id;
  } catch (err) {
    console.error('✗ Failed to send NIP-17 DM:');
    console.error(err);
    return null;
  }
}

// Step 5b: Verify and unwrap the NIP-17 DM
async function verifyNip17DirectMessage(expectedEventId) {
  console.log('\nStep 5b: Verifying and unwrapping NIP-17 DM...');
  console.log('Waiting 3 seconds for relay propagation...');
  await new Promise(resolve => setTimeout(resolve, 3000));
  
  try {
    // Query for gift wraps addressed to follower
    const events = await pool.querySync(
      TEST_RELAYS,
      {
        kinds: [1059], // Gift wrap kind
        '#p': [followerPk],
        limit: 100
      }
    );
    
    console.log(`✓ Received ${events.length} gift wrap events`);
    
    // Find our specific gift wrap
    const giftWrap = events.find(event => event.id === expectedEventId);
    
    if (giftWrap) {
      console.log('✓ Gift wrap found on relay!');
      console.log('  Event ID:', giftWrap.id);
      console.log('  Kind:', giftWrap.kind);
      console.log('  Ephemeral pubkey:', giftWrap.pubkey.substring(0, 16) + '...');
      
      // Unwrap the gift wrap to get the rumor
      try {
        const unwrapped = unwrapEvent(giftWrap, followerSk);
        
        console.log('✓ Gift wrap unwrapped successfully!');
        console.log('  Rumor kind:', unwrapped.kind);
        console.log('  Sender:', unwrapped.pubkey.substring(0, 16) + '...');
        console.log('  Content:', unwrapped.content);
        
        // Verify the content matches
        if (unwrapped.content === TEST_MESSAGE_NIP17 && unwrapped.pubkey === senderPk) {
          console.log('✓ Message content and sender verified!');
          return true;
        } else {
          console.log('✗ Message content or sender mismatch');
          return false;
        }
      } catch (err) {
        console.error('✗ Failed to unwrap gift wrap:');
        console.error(err);
        return false;
      }
    } else {
      console.log('✗ Gift wrap not found in query results');
      return false;
    }
  } catch (err) {
    console.error('✗ Error verifying NIP-17 DM:');
    console.error(err);
    return false;
  }
}

// Run the unified test suite
async function runTest() {
  const results = {
    contactListPublished: false,
    followerVerified: false,
    nip04DmSent: false,
    nip04DmVerified: false,
    nip17DmSent: false,
    nip17DmVerified: false
  };

  try {
    // Step 2: Publish contact list
    results.contactListPublished = await publishContactList();
    if (!results.contactListPublished) {
      console.log('\n✗ Test failed: Could not publish contact list');
      process.exit(1);
    }
    
    // Step 3: Verify follower
    results.followerVerified = await verifyFollower();
    
    // ===== NIP-04 Tests =====
    
    // Step 4a: Send NIP-04 DM
    const nip04DmEventId = await sendNip04DirectMessage();
    results.nip04DmSent = !!nip04DmEventId;
    
    if (nip04DmEventId) {
      // Step 5a: Verify NIP-04 DM
      results.nip04DmVerified = await verifyNip04DirectMessage(nip04DmEventId);
    }
    
    // ===== NIP-17 Tests =====
    
    // Step 4b: Send NIP-17 DM
    const nip17DmEventId = await sendNip17DirectMessage();
    results.nip17DmSent = !!nip17DmEventId;
    
    if (nip17DmEventId) {
      // Step 5b: Verify NIP-17 DM
      results.nip17DmVerified = await verifyNip17DirectMessage(nip17DmEventId);
    }
    
    // Final results
    console.log('\n=== Test Results Summary ===');
    console.log('Contact list published:', results.contactListPublished ? '✓' : '✗');
    console.log('Follower verified:', results.followerVerified ? '✓' : '✗');
    console.log('\nNIP-04 (Legacy Encrypted DMs):');
    console.log('  DM sent:', results.nip04DmSent ? '✓' : '✗');
    console.log('  DM verified:', results.nip04DmVerified ? '✓' : '✗');
    console.log('\nNIP-17 (Gift-Wrapped DMs):');
    console.log('  DM sent:', results.nip17DmSent ? '✓' : '✗');
    console.log('  DM verified:', results.nip17DmVerified ? '✓' : '✗');
    
    const allPassed = results.contactListPublished && 
                      results.nip04DmSent && 
                      results.nip04DmVerified &&
                      results.nip17DmSent &&
                      results.nip17DmVerified;
    
    if (allPassed) {
      console.log('\n✓ All tests passed!');
      console.log('\nTest accounts (save these if you want to inspect on nostr clients):');
      console.log('Sender NSEC:', senderNsec);
      console.log('Sender NPUB:', senderNpub);
      console.log('Follower NSEC:', followerNsec);
      console.log('Follower NPUB:', followerNpub);
      process.exit(0);
    } else {
      console.log('\n✗ Some tests failed');
      process.exit(1);
    }
  } catch (err) {
    console.error('\n✗ Test failed with error:');
    console.error(err);
    process.exit(1);
  }
}

// Start the test
runTest();
