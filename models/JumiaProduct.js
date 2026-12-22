const mongoose = require("mongoose");

const jumiaProductSchema = new mongoose.Schema(
  {
    sourceUrl: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    image: { type: String, default: "" },
    images: { type: [String], default: [] },

    sourcePrice: { type: Number, required: true, min: 0 },
    sourceOldPrice: { type: Number, default: null },
    sourceStock: { type: Number, default: 0 },
    sourceDeliveryFee: { type: Number, default: 0 },
    markup: { type: Number, default: 0 },

    price: { type: Number, required: true },
    originalPrice: { type: Number, default: null },
    stock: { type: Number, default: 0 },
    discountPercent: { type: Number, default: 0 },

    deliveryDaysFrom: { type: Number, default: 1 },
    deliveryDaysTo: { type: Number, default: 7 },
    deliveryDays: { type: Number, default: 7 },

    shipping: {
      categoryId: Number,
      weight: Number,
      length: Number,
      width: Number,
      height: Number
    },

    category: { type: String, required: true },
    attributes: { type: mongoose.Schema.Types.Mixed, default: {} },

    sourceType: { type: String, default: "jumia" },
    status: { type: String, enum: ["active", "inactive"], default: "active" }
  },
  { timestamps: true }
);

jumiaProductSchema.index({ sourceUrl: 1 }, { unique: true });

module.exports = mongoose.model("JumiaProduct", jumiaProductSchema);
