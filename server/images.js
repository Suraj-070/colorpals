import { DeleteObjectsCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'

const PARTS = { photo: 'image/jpeg', outline: 'image/png' }
const key = (room, part) => `rooms/${room}/${part}`

/** Shared photos in a private R2 bucket. Null unless all four settings are there. */
export function openImages({ R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET }) {
  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET) {
    console.log('No R2 settings: shared photo rooms are kept in memory only')
    return null
  }
  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
    requestChecksumCalculation: 'WHEN_REQUIRED', // R2 rejects the SDK's default extras
    responseChecksumValidation: 'WHEN_REQUIRED',
  })
  console.log('Shared photos are saved in R2')

  return {
    /** Uploads the picture and returns what is needed to fetch it again. */
    async put(room, picture) {
      const parts = Object.keys(PARTS).filter((part) => picture[part])
      await Promise.all(
        parts.map((part) =>
          client.send(new PutObjectCommand({ Bucket: R2_BUCKET, Key: key(room, part), Body: picture[part], ContentType: PARTS[part] })),
        ),
      )
      return { parts, width: picture.width, height: picture.height }
    },
    async get(room, { parts, width, height }) {
      const found = await Promise.all(
        parts.map(async (part) => {
          const reply = await client.send(new GetObjectCommand({ Bucket: R2_BUCKET, Key: key(room, part) }))
          return [part, Buffer.from(await reply.Body.transformToByteArray())]
        }),
      )
      return { ...Object.fromEntries(found), width, height }
    },
    async erase(room) {
      const Objects = Object.keys(PARTS).map((part) => ({ Key: key(room, part) }))
      await client.send(new DeleteObjectsCommand({ Bucket: R2_BUCKET, Delete: { Objects } }))
    },
  }
}
