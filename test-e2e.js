const { SimplePool } = require('nostr-tools/pool');
const { generateSecretKey, getPublicKey, finalizeEvent } = require('nostr-tools/pure');
const { nip19 } = require('nostr-tools');
const { encrypt, decrypt } = require('nostr-tools/nip04');
const { bytesToHex } = require('@noble/hashes/utils');

// Test configuration
const TEST_RELAYS = [
  'wss://relay.damus.io',
  'wss://nostr-pub.wellorder.net',
  'wss://relay.nostr.band'
];

const TEST_MESSAGE = 'This is an automated test message from nostr-dm-bot!';

console.log('=== Nostr DM Bot - End-to-End Test ===\n');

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

// Step 4: Send a DM from sender to follower
async function sendDirectMessage() {
  console.log('\nStep 4: Sending encrypted direct message from sender to follower...');
  
  try {
    // Encrypt the message using NIP-04
    const encryptedContent = await encrypt(senderSk, followerPk, TEST_MESSAGE);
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
    console.log(`✓ DM published to ${successful}/${TEST_RELAYS.length} relays`);
    console.log('  Event ID:', signedEvent.id);
    console.log('  Encrypted content length:', encryptedContent.length, 'chars');
    return signedEvent.id;
  } catch (err) {
    console.error('✗ Failed to send DM:');
    console.error(err);
    return null;
  }
}

// Step 5: Verify the DM was received
async function verifyDirectMessage(expectedEventId) {
  console.log('\nStep 5: Verifying DM was received...');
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
    
    console.log(`✓ Received ${events.length} DM events from sender`);
    
    // Find our specific DM
    const dmFound = events.find(event => event.id === expectedEventId);
    
    if (dmFound) {
      console.log('✓ DM found on relay!');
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
        
        if (decryptedContent === TEST_MESSAGE) {
          console.log('✓ Decrypted message matches original!');
          return true;
        } else {
          console.log('✗ Decrypted message does not match original');
          console.log('  Expected:', TEST_MESSAGE);
          console.log('  Got:', decryptedContent);
          return false;
        }
      } catch (err) {
        console.error('✗ Failed to decrypt message:');
        console.error(err);
        return false;
      }
    } else {
      console.log('✗ DM not found in query results');
      return false;
    }
  } catch (err) {
    console.error('✗ Error verifying DM:');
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
    
    // Step 3: Verify follower
    await verifyFollower();
    
    // Step 4: Send DM
    const dmEventId = await sendDirectMessage();
    if (!dmEventId) {
      console.log('\n✗ Test failed: Could not send DM');
      process.exit(1);
    }
    
    // Step 5: Verify DM
    const dmVerified = await verifyDirectMessage(dmEventId);
    
    // Final results
    console.log('\n=== Test Results ===');
    console.log('Contact list published:', contactListPublished ? '✓' : '✗');
    console.log('DM sent:', dmEventId ? '✓' : '✗');
    console.log('DM verified:', dmVerified ? '✓' : '✗');
    
    if (contactListPublished && dmEventId && dmVerified) {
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
