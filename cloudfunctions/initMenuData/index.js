const fs = require('fs')
const path = require('path')
const cloud = require('wx-server-sdk')
const menuData = require('./menu-data.json')

cloud.init({
  env: 'cloud1-d6gu2pmoobc6bd28a'
})

const db = cloud.database()
const DEFAULT_BATCH_SIZE = 10
const MAX_BATCH_SIZE = 10
const ADMIN_OPENIDS = new Set([
  'oLwc93Qe5SKWxmPE5dzHgrZ0Vn-E',
  'oLwc93WxPfE6HEamv_EmPjmHnTcE'
])

async function findOne(collectionName, condition) {
  const result = await db.collection(collectionName).where(condition).limit(1).get()
  return result.data && result.data[0]
}

async function upsertCategory(category) {
  const { seedKey, ...data } = category
  const existing = await findOne('dishCategory', { seedKey })

  if (existing) {
    await db.collection('dishCategory').doc(existing._id).update({
      data: {
        ...data,
        updateTime: db.serverDate()
      }
    })
    return existing._id
  }

  const result = await db.collection('dishCategory').add({
    data: {
      seedKey,
      ...data,
      createTime: db.serverDate(),
      updateTime: db.serverDate()
    }
  })
  return result._id
}

async function findExistingDish(dish) {
  const bySeedKey = await findOne('dish', { seedKey: dish.seedKey })
  if (bySeedKey) return bySeedKey
  return findOne('dish', { name: dish.name })
}

async function resolveDishImage(dish, existing) {
  if (dish.packagedImage) return dish.packagedImage
  if (!dish.bundledImage) return ''

  const existingImage = String(existing && existing.image || '')
  if (existingImage.startsWith('cloud://')) {
    return existingImage
  }

  const localPath = path.join(__dirname, 'menu-images', dish.bundledImage)
  const fileContent = fs.readFileSync(localPath)
  const uploadResult = await cloud.uploadFile({
    cloudPath: `menu-images/${dish.bundledImage}`,
    fileContent
  })
  return uploadResult.fileID
}

async function upsertDish(dish, categoryIds, categoryNames) {
  const existing = await findExistingDish(dish)
  const image = await resolveDishImage(dish, existing)
  const tags = dish.options.length > 0 ? [{
    id: `${dish.seedKey}_tag`,
    name: dish.tagName,
    type: 'single',
    required: true,
    options: dish.options
  }] : []
  const data = {
    seedKey: dish.seedKey,
    name: dish.name,
    description: dish.description,
    categoryId: categoryIds[dish.categoryKey],
    categoryName: categoryNames[dish.categoryKey],
    image,
    images: image ? [image] : [],
    price: dish.price,
    status: 1,
    sort: dish.sort,
    skus: [{
      id: 'default',
      name: '默认规格',
      price: dish.price,
      status: 1,
      sort: 0
    }],
    tags,
    updateTime: db.serverDate()
  }

  if (existing) {
    await db.collection('dish').doc(existing._id).update({ data })
    return 'updated'
  }

  await db.collection('dish').add({
    data: {
      ...data,
      createTime: db.serverDate()
    }
  })
  return 'created'
}

async function removeUnusedLegacyCategory() {
  const legacy = await findOne('dishCategory', { seedKey: 'menu_category_single' })
  if (!legacy) return

  const dishCount = await db.collection('dish').where({ categoryId: legacy._id }).count()
  if (dishCount.total === 0) {
    await db.collection('dishCategory').doc(legacy._id).remove()
  }
}

exports.main = async (event = {}) => {
  const { OPENID: openid } = cloud.getWXContext()

  try {
    if (!ADMIN_OPENIDS.has(openid)) {
      return { success: false, error: '仅管理员可以导入菜单' }
    }

    const admin = await findOne('admin', { _openid: openid })
    if (!admin) {
      return { success: false, error: '管理员资料尚未同步，请重新登录后台' }
    }

    const offset = Math.max(0, Number(event.offset) || 0)
    const requestedBatchSize = Number(event.batchSize) || DEFAULT_BATCH_SIZE
    const batchSize = Math.min(MAX_BATCH_SIZE, Math.max(1, requestedBatchSize))

    if (offset === 0) {
      const settingsAdmin = await findOne('admin', { isPrimary: true }) || admin
      await db.collection('admin').doc(settingsAdmin._id).update({
        data: {
          shopName: '老陶记麻辣烫',
          welcomeText: '欢迎同学们点餐！！',
          businessHours: '24小时营业',
          shopAddress: '芜湖市繁昌区繁阳镇金颚路彩印厂南起第一间',
          deliveryArea: '点对点送繁昌大学城',
          servicePhone: '13514916382',
          updateTime: db.serverDate()
        }
      })
    }

    const categoryIds = {}
    const categoryNames = {}
    await Promise.all(menuData.categories.map(async category => {
      categoryIds[category.seedKey] = await upsertCategory(category)
      categoryNames[category.seedKey] = category.name
    }))

    const batch = menuData.dishes.slice(offset, offset + batchSize)
    const results = await Promise.all(
      batch.map(dish => upsertDish(dish, categoryIds, categoryNames))
    )
    const imported = offset + batch.length
    const done = imported >= menuData.dishes.length

    if (done) {
      await removeUnusedLegacyCategory()
    }

    return {
      success: true,
      data: {
        categories: menuData.categories.length,
        total: menuData.dishes.length,
        imported,
        created: results.filter(result => result === 'created').length,
        updated: results.filter(result => result === 'updated').length,
        nextOffset: done ? null : imported,
        done
      }
    }
  } catch (err) {
    console.error('导入菜单失败', err)
    return {
      success: false,
      error: err.message || '导入菜单失败'
    }
  }
}
