// Encryption for offline downloads: AES-256-CTR, file = [16-byte IV][ciphertext]. Files only play inside Zsound.
import crypto from 'crypto'

export function seal(key: Buffer, plain: Buffer): Buffer {
  const iv = crypto.randomBytes(16)
  const cipher = crypto.createCipheriv('aes-256-ctr', key, iv)
  return Buffer.concat([iv, cipher.update(plain), cipher.final()])
}

export function open(key: Buffer, file: Buffer): Buffer {
  const decipher = crypto.createDecipheriv('aes-256-ctr', key, file.subarray(0, 16))
  return Buffer.concat([decipher.update(file.subarray(16)), decipher.final()])
}
