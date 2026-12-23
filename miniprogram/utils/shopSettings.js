const DEFAULT_SHOP_SETTINGS = {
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

function normalizeText(value, fallback, maxLength) {
  const text = String(value || '').trim()
  return (text || fallback).slice(0, maxLength)
}

function normalizeCoordinate(value, min, max) {
  if (value === undefined || value === null || value === '') return null
  const coordinate = Number(value)
  return Number.isFinite(coordinate) && coordinate >= min && coordinate <= max
    ? coordinate
    : null
}

function normalizeShopSettings(settings = {}) {
  const welcomeText = settings.welcomeText === '欢迎点餐！'
    ? DEFAULT_SHOP_SETTINGS.welcomeText
    : settings.welcomeText
  const businessHours = settings.businessHours === '10:00—20:00'
    ? DEFAULT_SHOP_SETTINGS.businessHours
    : settings.businessHours

  return {
    shopName: normalizeText(
      settings.shopName,
      DEFAULT_SHOP_SETTINGS.shopName,
      20
    ),
    welcomeText: normalizeText(
      welcomeText,
      DEFAULT_SHOP_SETTINGS.welcomeText,
      48
    ),
    businessHours: normalizeText(
      businessHours,
      DEFAULT_SHOP_SETTINGS.businessHours,
      24
    ),
    shopAddress: normalizeText(
      settings.shopAddress,
      DEFAULT_SHOP_SETTINGS.shopAddress,
      80
    ),
    deliveryArea: normalizeText(
      settings.deliveryArea,
      DEFAULT_SHOP_SETTINGS.deliveryArea,
      40
    ),
    servicePhone: normalizeText(
      settings.servicePhone,
      DEFAULT_SHOP_SETTINGS.servicePhone,
      20
    ),
    shopAnnouncement: normalizeText(
      settings.shopAnnouncement,
      DEFAULT_SHOP_SETTINGS.shopAnnouncement,
      300
    ),
    shopLatitude: normalizeCoordinate(settings.shopLatitude, -90, 90),
    shopLongitude: normalizeCoordinate(settings.shopLongitude, -180, 180),
    shopLocationName: normalizeText(
      settings.shopLocationName,
      '',
      80
    )
  }
}

async function loadShopSettings(db) {
  try {
    const res = await db.collection('admin')
      .where({ isPrimary: true })
      .field({
        shopName: true,
        welcomeText: true,
        businessHours: true,
        shopAddress: true,
        deliveryArea: true,
        servicePhone: true,
        shopAnnouncement: true,
        shopLatitude: true,
        shopLongitude: true,
        shopLocationName: true
      })
      .limit(1)
      .get()

    return normalizeShopSettings((res.data || [])[0])
  } catch (err) {
    console.warn('读取店铺设置失败，使用默认配置', err)
    return { ...DEFAULT_SHOP_SETTINGS }
  }
}

async function saveShopSettings(db, settings) {
  const normalized = normalizeShopSettings(settings)
  const res = await db.collection('admin').where({ isPrimary: true }).limit(1).get()
  const admin = (res.data || [])[0]

  if (!admin || !admin._id) {
    throw new Error('管理员配置不存在')
  }

  await db.collection('admin').doc(admin._id).update({
    data: {
      ...normalized,
      updateTime: db.serverDate()
    }
  })

  return normalized
}

module.exports = {
  DEFAULT_SHOP_SETTINGS,
  normalizeShopSettings,
  loadShopSettings,
  saveShopSettings
}
