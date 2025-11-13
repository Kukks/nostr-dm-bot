const { SimplePool } = require('nostr-tools/pool');
const { generateSecretKey, getPublicKey, finalizeEvent } = require('nostr-tools/pure');
const { nip19 } = require('nostr-tools');
const { wrapEvent, unwrapEvent } = require('nostr-tools/nip17');
const { bytesToHex } = require('@noble/hashes/utils');

// Test configuration
const TEST_RELAYS = [
  'wss://relay.damus.io',
  'wss://nostr-pub.wellorder.net',
  'wss://relay.nostr.band'
];

const TEST_MESSAGE = 'This is a NIP-17 gift-wrapped test message!';

console.log('=== Nostr DM Bot - NIP-17 Test ===\n');

// Step 1: Generate two accounts
console.log('Step 1: Generating test accounts...');
const senderSk = generateSecretKey();
const senderSkHex = bytesToHex(senderSk);
const senderPk = getPublicKey(senderSk);
const senderNsec = nip19.nsecEncode(senderSk);
const senderNpub = nip19.npubEncode(senderPk);

const followerSk = generateSecretKey();
const followerSkHex = bytesToHex(followerSk);
const followerPk = getPublicKey(followerSk);
const followerNsec = nip19.nsecEncode(followerSk);
const followerNpub = nip19.npubEncode(followerPk);

console.log('✓ Sender account created');
console.log('  NPUB:', senderNpub);
console.log('✓ Follower account created');
console.log('  NPUB:', followerNpub);
console.log();

// Initialize pool
const pool = new SimplePool();

// Step 2: Create and publish a contact list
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
    return true;
  } catch (err) {
    console.error('✗ Failed to publish contact list:');
    console.error(err);
    return false;
  }
}

// Step 3: Send a NIP-17 gift-wrapped DM
async function sendNip17DirectMessage() {
  console.log('\nStep 3: Sending NIP-17 gift-wrapped DM...');
  
  try {
    console.log('✓ Preparing message');
    console.log('  Content:', TEST_MESSAGE);
    
    // Create recipient object
    const recipient = {
      publicKey: followerPk,
      relayUrl: TEST_RELAYS[0] // Optional: specify preferred relay
    };
    
    // Wrap the message (creates rumor, seal, and gift wrap)
    // wrapEvent(senderPrivateKey, recipient, message, conversationTitle?, replyTo?)
    const giftWrap = wrapEvent(senderSk, recipient, TEST_MESSAGE);
    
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

// Step 4: Verify and unwrap the DM
async function verifyNip17DirectMessage(expectedEventId) {
  console.log('\nStep 4: Verifying and unwrapping NIP-17 DM...');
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
        // unwrapEvent(giftWrap, recipientPrivateKey)
        const unwrapped = unwrapEvent(giftWrap, followerSk);
        
        console.log('✓ Gift wrap unwrapped successfully!');
        console.log('  Rumor kind:', unwrapped.kind);
        console.log('  Sender:', unwrapped.pubkey.substring(0, 16) + '...');
        console.log('  Content:', unwrapped.content);
        
        // Verify the content matches
        if (unwrapped.content === TEST_MESSAGE && unwrapped.pubkey === senderPk) {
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

// Run the test
async function runTest() {
  try {
    // Step 2: Publish contact list
    const contactListPublished = await publishContactList();
    if (!contactListPublished) {
      console.log('\n✗ Test failed: Could not publish contact list');
      process.exit(1);
    }
    
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    // Step 3: Send NIP-17 DM
    const dmEventId = await sendNip17DirectMessage();
    if (!dmEventId) {
      console.log('\n✗ Test failed: Could not send NIP-17 DM');
      process.exit(1);
    }
    
    // Step 4: Verify NIP-17 DM
    const dmVerified = await verifyNip17DirectMessage(dmEventId);
    
    // Final results
    console.log('\n=== Test Results ===');
    console.log('Contact list published:', contactListPublished ? '✓' : '✗');
    console.log('NIP-17 DM sent:', dmEventId ? '✓' : '✗');
    console.log('NIP-17 DM verified:', dmVerified ? '✓' : '✗');
    
    if (contactListPublished && dmEventId && dmVerified) {
      console.log('\n✓ All NIP-17 tests passed!');
      console.log('\nTest accounts:');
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
