const JumiaProduct = require("../models/JumiaProduct");

const saveJumiaProduct = async (req, res) => {
  try {
    const {
      sourceUrl, name, description, image, images,
      sourcePrice, sourceOldPrice, sourceStock,
      sourceDeliveryFee, markup, deliveryDaysFrom,
      deliveryDaysTo, shipping, category, attributes
    } = req.body;

    if (!sourceUrl || !name || !category) {
      return res.status(400).json({
        success: false,
        message: "Source URL, product name and category are required."
      });
    }

    const parsedUrl = new URL(sourceUrl);

    if (!["jumia.com.ng", "www.jumia.com.ng"].includes(parsedUrl.hostname)) {
      return res.status(400).json({
        success: false,
        message: "Only Jumia Nigeria product links are accepted."
      });
    }

    const cost = Number(sourcePrice);
    const fee = Number(sourceDeliveryFee || 0);
    const extra = Number(markup || 0);
    const original = sourceOldPrice == null ? null : Number(sourceOldPrice);
    const stock = Number(sourceStock || 0);

    if (!Number.isFinite(cost) || cost <= 0 ||
        !Number.isFinite(fee) || fee < 0 ||
        !Number.isFinite(extra) || extra < 0 ||
        !Number.isFinite(stock) || stock < 0 ||
        (original !== null && (!Number.isFinite(original) || original < 0))) {
      return res.status(400).json({
        success: false,
        message: "Invalid product price, markup or stock."
      });
    }

    const price = cost + fee + extra;
    const originalPrice = original === null ? null : original + fee + extra;
    const discountPercent = originalPrice > price
      ? Math.round(((originalPrice - price) / originalPrice) * 100)
      : 0;

    const from = Number(deliveryDaysFrom || 1);
    const to = Number(deliveryDaysTo || 7);

    if (!Number.isInteger(from) || !Number.isInteger(to) ||
        from < 1 || to < from) {
      return res.status(400).json({
        success: false,
        message: "Invalid delivery period."
      });
    }

    const productImages = Array.isArray(images)
      ? images.filter(url => typeof url === "string" && /^https?:\/\//i.test(url))
      : [];

    const mainImage = typeof image === "string" && /^https?:\/\//i.test(image)
      ? image
      : productImages[0] || "";

    if (!mainImage) {
      return res.status(400).json({
        success: false,
        message: "At least one valid product image is required."
      });
    }

    const product = await JumiaProduct.findOneAndUpdate(
      { sourceUrl: parsedUrl.toString() },
      {
        $set: {
          sourceUrl: parsedUrl.toString(),
          name: name.trim(),
          description: String(description || ""),
          image: mainImage,
          images: productImages,
          sourcePrice: cost,
          sourceOldPrice: original,
          sourceStock: stock,
          sourceDeliveryFee: fee,
          markup: extra,
          price,
          originalPrice,
          stock: Math.floor(stock / 2),
          discountPercent,
          deliveryDaysFrom: from,
          deliveryDaysTo: to,
          deliveryDays: to,
          shipping: shipping || {},
          category: String(category),
          attributes: attributes || {},
          sourceType: "jumia",
          status: "active"
        }
      },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    );

    return res.status(200).json({
      success: true,
      message: "Jumia product saved successfully.",
      product
    });
  } catch (error) {
    console.error("JUMIA PRODUCT SAVE ERROR:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to save Jumia product."
    });
  }
};

const getJumiaProducts = async (req, res) => {
  try {
    const products = await JumiaProduct.find({ status: "active" })
      .sort({ createdAt: -1 })
      .lean();

    const normalizedProducts = products.map(product => ({
      ...product,
      price: product.price ?? product.sellingPrice,
      stock: product.stock ?? product.availableStock,
      originalPrice: product.originalPrice ?? product.sourceOldPrice
    }));

    return res.json({ success: true, products: normalizedProducts });
  } catch (error) {
    console.error("JUMIA PRODUCTS LOAD ERROR:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load marketplace products."
    });
  }
};

const getJumiaProduct = async (req, res) => {
  try {
    const product = await JumiaProduct.findOne({
      _id: req.params.id,
      status: "active"
    }).lean();

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found."
      });
    }

    const normalizedProduct = {
      ...product,
      price: product.price ?? product.sellingPrice,
      stock: product.stock ?? product.availableStock,
      originalPrice: product.originalPrice ?? product.sourceOldPrice
    };

    return res.json({ success: true, product: normalizedProduct });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: "Invalid product ID."
    });
  }
};

module.exports = {
  saveJumiaProduct,
  getJumiaProducts,
  getJumiaProduct
};
