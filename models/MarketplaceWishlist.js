const mongoose = require("mongoose");

const marketplaceWishlistSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "JumiaProduct",
      required: true,
    },
  },
  { timestamps: true }
);

marketplaceWishlistSchema.index(
  { user: 1, product: 1 },
  { unique: true }
);

module.exports = mongoose.model(
  "MarketplaceWishlist",
  marketplaceWishlistSchema
);
