const mongoose = require("mongoose");
const MarketplaceWishlist = require("../models/MarketplaceWishlist");
const JumiaProduct = require("../models/JumiaProduct");

const getWishlist = async (req, res) => {
  try {
    const items = await MarketplaceWishlist.find({ user: req.user.id })
      .populate({
        path: "product",
        match: { status: "active" },
      })
      .sort({ createdAt: -1 })
      .lean();

    const unavailableIds = items
      .filter((item) => !item.product)
      .map((item) => item._id);

    if (unavailableIds.length) {
      await MarketplaceWishlist.deleteMany({
        _id: { $in: unavailableIds },
        user: req.user.id,
      });
    }

    return res.json({
      success: true,
      products: items
        .filter((item) => item.product)
        .map((item) => ({
          wishlistId: item._id,
          product: item.product,
        })),
    });
  } catch (error) {
    console.error("MARKETPLACE WISHLIST LOAD ERROR:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load wishlist.",
    });
  }
};

const addToWishlist = async (req, res) => {
  try {
    const { productId } = req.params;

    if (!mongoose.isValidObjectId(productId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
    }

    const product = await JumiaProduct.findOne({
      _id: productId,
      status: "active",
    }).select("_id");

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Marketplace product not found.",
      });
    }

    await MarketplaceWishlist.updateOne(
      { user: req.user.id, product: productId },
      { $setOnInsert: { user: req.user.id, product: productId } },
      { upsert: true }
    );

    return res.json({
      success: true,
      message: "Product added to wishlist.",
      isWishlisted: true,
    });
  } catch (error) {
    console.error("MARKETPLACE WISHLIST ADD ERROR:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to add product to wishlist.",
    });
  }
};

const removeFromWishlist = async (req, res) => {
  try {
    const { productId } = req.params;

    if (!mongoose.isValidObjectId(productId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
    }

    await MarketplaceWishlist.deleteOne({
      user: req.user.id,
      product: productId,
    });

    return res.json({
      success: true,
      message: "Product removed from wishlist.",
      isWishlisted: false,
    });
  } catch (error) {
    console.error("MARKETPLACE WISHLIST REMOVE ERROR:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to remove product from wishlist.",
    });
  }
};

module.exports = {
  getWishlist,
  addToWishlist,
  removeFromWishlist,
};
