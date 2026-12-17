const crypto = require('crypto');
const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

// Apna 40-hex PKH yahan paste karo
const pkh = '3168211a57b71221ea82f4cf0d233f7e9423966b';

// 1. Version byte '00' aage jodo (21 bytes)
const versioned = Buffer.from('00' + pkh, 'hex');

// 2. Double SHA256 -> pehle 4 bytes = Checksum
const h1 = crypto.createHash('sha256').update(versioned).digest();
const h2 = crypto.createHash('sha256').update(h1).digest();
const checksum = h2.subarray(0, 4);

// 3. 25 bytes = Version (1) + PKH (20) + Checksum (4)
const payload = Buffer.concat([versioned, checksum]);

// 4. Base58 encode (repeated divide by 58 + leading '00' -> '1')
let num = BigInt('0x' + payload.toString('hex'));
let address = '';
while (num > 0n) {
  address = ALPHABET[Number(num % 58n)] + address;
  num = num / 58n;
}
for (const byte of payload) {
  if (byte === 0) address = '1' + address;
  else break;
}

console.log('Versioned PKH (21 bytes):', versioned.toString('hex'));
console.log('Checksum (4 bytes)      :', checksum.toString('hex'));
console.log('Bitcoin Address         :', address);