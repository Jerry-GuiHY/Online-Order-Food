const BUSINESS_START_MINUTES = 0
const LAST_SCHEDULED_MINUTES = 23 * 60 + 30
const DELIVERY_INTERVAL_MINUTES = 30
const SCHEDULE_LEAD_MINUTES = 60
const ASAP_DELIVERY_TEXT = '尽快送达（预计40分钟）'
const STANDARD_DELIVERY_FEE = 2.25
const FREE_DELIVERY_TIMES = ['11:30', '13:00', '17:30', '18:30']

function formatMinutes(minutes) {
  const hour = Math.floor(minutes / 60)
  const minute = minutes % 60
  return `${hour < 10 ? '0' : ''}${hour}:${minute < 10 ? '0' : ''}${minute}`
}

function getEarliestScheduledMinutes(currentMinutes) {
  const withLeadTime = currentMinutes + SCHEDULE_LEAD_MINUTES
  const roundedDown = Math.floor(withLeadTime / DELIVERY_INTERVAL_MINUTES) * DELIVERY_INTERVAL_MINUTES
  return Math.max(BUSINESS_START_MINUTES, roundedDown)
}

function buildDeliveryOptions(now = new Date()) {
  const currentMinutes = now.getHours() * 60 + now.getMinutes()
  const options = [ASAP_DELIVERY_TEXT]
  const earliest = getEarliestScheduledMinutes(currentMinutes)

  for (let minutes = earliest; minutes <= LAST_SCHEDULED_MINUTES; minutes += DELIVERY_INTERVAL_MINUTES) {
    options.push(`今天 ${formatMinutes(minutes)}`)
  }
  return options
}

function calculateDeliveryFee(deliveryTime) {
  const match = /^今天 (\d{2}:\d{2})$/.exec(String(deliveryTime || ''))
  return match && FREE_DELIVERY_TIMES.includes(match[1]) ? 0 : STANDARD_DELIVERY_FEE
}

module.exports = {
  ASAP_DELIVERY_TEXT,
  STANDARD_DELIVERY_FEE,
  FREE_DELIVERY_TIMES,
  buildDeliveryOptions,
  calculateDeliveryFee,
  getEarliestScheduledMinutes
}
