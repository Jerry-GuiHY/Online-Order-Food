const cloud = require('wx-server-sdk')

cloud.init({
  env: 'cloud1-d6gu2pmoobc6bd28a'
})

const db = cloud.database()
const _ = db.command
const AUTO_ACCEPT_DELAY_MS = 2 * 60 * 1000
const BATCH_SIZE = 100

exports.main = async () => {
  const cutoff = new Date(Date.now() - AUTO_ACCEPT_DELAY_MS)
  let accepted = 0
  let skipped = 0

  while (true) {
    const pendingRes = await db.collection('order').where({
      type: 'order',
      pay_status: true,
      status: 4,
      payTime: _.lte(cutoff)
    }).limit(BATCH_SIZE).get()

    const orders = pendingRes.data || []
    if (orders.length === 0) break
    let batchAccepted = 0

    for (const pendingOrder of orders) {
      try {
        await db.runTransaction(async transaction => {
          const latestRes = await transaction.collection('order').doc(pendingOrder._id).get()
          const latest = latestRes.data
          const payTime = latest && latest.payTime ? new Date(latest.payTime).getTime() : NaN

          if (!latest || !latest.pay_status || latest.status !== 4 || !Number.isFinite(payTime) || payTime > cutoff.getTime()) {
            throw new Error('ORDER_STATE_CHANGED')
          }

          await transaction.collection('order').doc(pendingOrder._id).update({
            data: {
              status: 1,
              preparationTime: db.serverDate(),
              autoAccepted: true,
              autoAcceptTime: db.serverDate()
            }
          })
        })
        accepted += 1
        batchAccepted += 1
      } catch (err) {
        if (err.message === 'ORDER_STATE_CHANGED') {
          skipped += 1
          continue
        }
        console.error('Auto accept order failed:', pendingOrder._id, err)
        skipped += 1
      }
    }

    if (orders.length < BATCH_SIZE || batchAccepted === 0) break
  }

  return {
    success: true,
    cutoff,
    accepted,
    skipped
  }
}
