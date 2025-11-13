const { generateSecretKey, getPublicKey } = require('nostr-tools/pure');
const { nip19 } = require('nostr-tools');
const { bytesToHex } = require('@noble/hashes/utils');

// Generate a new secret key
const sk = generateSecretKey();
const pk = getPublicKey(sk);

// Convert to hex format
const skHex = bytesToHex(sk);

// Encode in bech32 format (nsec and npub)
const nsec = nip19.nsecEncode(sk);
const npub = nip19.npubEncode(pk);

console.log('=== New Nostr Key Pair Generated ===\n');
console.log('Private Key (hex):', skHex);
console.log('Public Key (hex):', pk);
console.log('\n--- Bech32 Format (use these) ---');
console.log('NSEC (private):', nsec);
console.log('NPUB (public):', npub);
console.log('\n=== Add to your .env file ===');
console.log(`NSEC="${nsec}"`);
console.log('\n⚠️  IMPORTANT: Keep your NSEC private! Never share it or commit it to git.');
