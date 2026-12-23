const cloud = require('wx-server-sdk')

cloud.init({
  env: 'cloud1-d6gu2pmoobc6bd28a'
})

const db = cloud.database()
const POLICY_VERSION = 'admin-allowlist-20260810-v3'

const APPROVED_ADMINS = [
  { openid: 'REPLACEME_OPENID', name: 'REPLACEME_NAME' },
  { openid: 'REPLACEME_OPENID', name: 'REPLACEME_NAME' },
  { openid: 'REPLACEME_OPENID', name: 'REPLACEME_NAME' },
  { openid: 'REPLACEME_OPENID', name: 'REPLACEME_NAME' }
]

const DEFAULT_SETTINGS = {
  shopName: '老陶记麻辣烫',
  welcomeText: '欢迎同学们点餐！！',
  businessHours: '24小时营业',
  shopAddress: '芜湖市繁昌区繁阳镇金颚路彩印厂南起第一间',
  deliveryArea: '点对点送繁昌大学城',
  servicePhone: '13514916382',
  shopAnnouncement: '欢迎同学们点餐！！',
  shopLatitude: null,
  shopLongitude: null,
  shopLocationName: ''
}

function getApprovedAdmin(openid) {
  return APPROVED_ADMINS.find(admin => admin.openid === openid)
}

function adminResult(data) {
  return {
    policyVersion: POLICY_VERSION,
    ...data
  }
}

async function getAdminRecords() {
  const result = await db.collection('admin').limit(100).get()
  return result.data || []
}

function getPrimaryAdmin(records) {
  return records.find(record => record.isPrimary === true) ||
    records.find(record => String(record.password || '').length >= 6) ||
    records[0] || null
}

function getSharedSettings(primary) {
  const settings = {}
  Object.keys(DEFAULT_SETTINGS).forEach(key => {
    settings[key] = primary && primary[key] !== undefined
      ? primary[key]
      : DEFAULT_SETTINGS[key]
  })
  return settings
}

async function syncApprovedAdmins(records, password) {
  const primary = getPrimaryAdmin(records)
  const keptRecordIds = new Set()
  const sharedData = {
    ...getSharedSettings(primary),
    password,
    enabled: true,
    updateTime: db.serverDate()
  }

  for (const approved of APPROVED_ADMINS) {
    const existing = records.find(record => record._openid === approved.openid)
    if (existing) {
      keptRecordIds.add(existing._id)
      await db.collection('admin').doc(existing._id).update({
        data: {
          ...sharedData,
          adminName: approved.name,
          isPrimary: approved.openid === APPROVED_ADMINS[0].openid
        }
      })
    } else {
      await db.collection('admin').add({
        data: {
          _openid: approved.openid,
          ...sharedData,
          adminName: approved.name,
          isPrimary: approved.openid === APPROVED_ADMINS[0].openid,
          createTime: db.serverDate()
        }
      })
    }
  }

  const revoked = records.filter(record => !keptRecordIds.has(record._id))
  for (const record of revoked) {
    await db.collection('admin').doc(record._id).remove()
  }
}

exports.main = async (event = {}) => {
  const { OPENID: openid } = cloud.getWXContext()
  const approved = getApprovedAdmin(openid)
  const action = String(event.action || 'authorize')

  if (!approved) {
    return adminResult({
      success: true,
      allowed: false,
      error: '当前微信账号没有管理员权限'
    })
  }

  if (action === 'authorize') {
    return adminResult({ success: true, allowed: true, adminName: approved.name })
  }

  try {
    const records = await getAdminRecords()
    const primary = getPrimaryAdmin(records)
    const currentPassword = primary ? String(primary.password || '') : ''

    if (action === 'check') {
      if (currentPassword.length < 6) {
        return adminResult({ success: true, allowed: true, needsPasswordSetup: true })
      }
      await syncApprovedAdmins(records, currentPassword)
      return adminResult({ success: true, allowed: true, needsPasswordSetup: false })
    }

    if (action === 'setupPassword') {
      const password = String(event.password || '').trim()
      if (currentPassword.length >= 6) {
        return adminResult({ success: false, allowed: true, error: '管理员密码已经设置' })
      }
      if (password.length < 6) {
        return adminResult({ success: false, allowed: true, error: '密码长度不能少于6位' })
      }
      await syncApprovedAdmins(records, password)
      return adminResult({ success: true, allowed: true })
    }

    if (action === 'verifyPassword') {
      if (!currentPassword || String(event.password || '').trim() !== currentPassword) {
        return adminResult({ success: false, allowed: true, error: '密码错误' })
      }
      await syncApprovedAdmins(records, currentPassword)
      return adminResult({ success: true, allowed: true })
    }

    if (action === 'changePassword') {
      const oldPassword = String(event.oldPassword || '').trim()
      const newPassword = String(event.newPassword || '').trim()
      if (!currentPassword || oldPassword !== currentPassword) {
        return adminResult({ success: false, allowed: true, error: '原密码错误' })
      }
      if (newPassword.length < 6) {
        return adminResult({ success: false, allowed: true, error: '新密码长度不能少于6位' })
      }
      await syncApprovedAdmins(records, newPassword)
      return adminResult({ success: true, allowed: true })
    }

    return adminResult({ success: false, allowed: true, error: '管理员操作无效' })
  } catch (err) {
    console.error('管理员权限处理失败', err)
    return adminResult({
      success: false,
      allowed: true,
      error: err.message || '管理员权限处理失败'
    })
  }
}