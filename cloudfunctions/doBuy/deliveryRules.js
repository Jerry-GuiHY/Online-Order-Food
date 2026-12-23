const BUSINESS_START_MINUTES = 0
const LAST_SCHEDULED_MINUTES = 23 * 60 + 30
const DELIVERY_INTERVAL_MINUTES = 30
const SCHEDULE_LEAD_MINUTES = 60
const ASAP_DELIVERY_TEXT = '尽快送达（预计40分钟）'
const STANDARD_DELIVERY_FEE = 2.25
const FREE_DELIVERY_TIMES = ['11:30', '13:00', '17:30', '18:30']

function getEarliestScheduledMinutes(currentMinutes) {
  const withLeadTime = currentMinutes + SCHEDULE_LEAD_MINUTES
  const roundedDown = Math.floor(withLeadTime / DELIVERY_INTERVAL_MINUTES) * DELIVERY_INTERVAL_MINUTES
  return Math.max(BUSINESS_START_MINUTES, roundedDown)
}

function isValidDeliveryTime(deliveryTime, currentMinutes) {
  if (deliveryTime === ASAP_DELIVERY_TEXT) {
    return true
  }

  const match = /^今天 (\d{2}):(00|30)$/.exec(String(deliveryTime || ''))
  if (!match) return false

  const scheduledMinutes = Number(match[1]) * 60 + Number(match[2])
  return scheduledMinutes >= getEarliestScheduledMinutes(currentMinutes) &&
    scheduledMinutes <= LAST_SCHEDULED_MINUTES
}

function calculateDeliveryFee(deliveryTime) {
  const match = /^今天 (\d{2}:\d{2})$/.exec(String(deliveryTime || ''))
  return match && FREE_DELIVERY_TIMES.includes(match[1]) ? 0 : STANDARD_DELIVERY_FEE
}

module.exports = {
  ASAP_DELIVERY_TEXT,
  STANDARD_DELIVERY_FEE,
  FREE_DELIVERY_TIMES,
  calculateDeliveryFee,
  getEarliestScheduledMinutes,
  isValidDeliveryTime
}
