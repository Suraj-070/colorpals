import { MongoClient } from 'mongodb'

/** Rooms on disk, so they survive a restart. Does nothing without MONGODB_URI. */
export async function openStore(uri, lifeOf, images) {
  const idle = { load: async () => [], save() {}, savePaint() {}, addStroke() {}, removeStroke() {}, erase() {}, close: async () => {} }
  if (!uri) {
    console.log('No MONGODB_URI: rooms are kept in memory only')
    return idle
  }
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 })
  try {
    await client.connect()
  } catch (error) {
    console.warn(`Cannot reach MongoDB (${error.name}): rooms are kept in memory only`)
    await client.close()
    return idle
  }
  const db = client.db('colorpals')
  const rooms = db.collection('rooms')
  const strokes = db.collection('strokes') // separate: a busy room would outgrow one document
  await strokes.createIndex({ room: 1, 'stroke.order': 1 })
  console.log('Rooms are saved in MongoDB')

  // One write at a time, in the order things happened. Painting never waits.
  let queue = Promise.resolve()
  const later = (write) => {
    queue = queue.then(write).catch((error) => console.warn('Saving a room failed:', error.message))
  }
  const erase = async (id) => {
    const room = await rooms.findOne({ _id: id })
    if (room?.picture) await images?.erase(id)
    await rooms.deleteOne({ _id: id })
    await strokes.deleteMany({ room: id })
  }

  return {
    async load() {
      for (const old of await rooms.find().toArray()) if (old.touched.getTime() + lifeOf(old) < Date.now()) await erase(old._id)
      const found = await rooms.find().toArray()
      return Promise.all(
        found.map(async (room) => ({
          ...room,
          paint: room.paint?.buffer, // stored as binary
          back: room.back?.buffer,
          strokes: (await strokes.find({ room: room._id }).sort({ 'stroke.order': 1 }).toArray()).map((d) => d.stroke),
        })),
      )
    },
    save(id, { pageId, hostId, locked, banned, stored, paper }) {
      // `stored` points at the photo in R2; the image itself never goes in here.
      const fields = { pageId, hostId, locked, paper: paper ?? null, banned: [...banned], picture: stored ?? null, touched: new Date() }
      later(() => rooms.updateOne({ _id: id }, { $set: fields }, { upsert: true }))
    },
    savePaint(id, layers) {
      const set = Object.fromEntries(Object.entries(layers).filter(([, v]) => v))
      later(() => rooms.updateOne({ _id: id }, { $set: set }, { upsert: true }))
    },
    addStroke(id, stroke) {
      later(async () => {
        await strokes.insertOne({ _id: `${id}:${stroke.id}`, room: id, stroke })
        await rooms.updateOne({ _id: id }, { $set: { touched: new Date() } })
      })
    },
    removeStroke(id, strokeId) {
      later(() => strokes.deleteOne({ _id: `${id}:${strokeId}` }))
    },
    erase(id) {
      later(() => erase(id))
    },
    async close() {
      await queue
      await client.close()
    },
  }
}
