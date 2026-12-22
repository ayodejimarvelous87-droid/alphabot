const mongoose = require("mongoose");

const marketplaceFollowSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    storeId: {
      type: String,
      required: true,
      trim: true,
    },
  },
  { timestamps: true }
);

marketplaceFollowSchema.index(
  { user: 1, storeId: 1 },
  { unique: true }
);

module.exports = mongoose.model(
  "MarketplaceFollow",
  marketplaceFollowSchema
);
