const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const MarketplaceFollow = require("../models/MarketplaceFollow");

const getOptionalUser = async (req) => {
  try {
    const token = req.headers.authorization?.split(" ")[1];
    if (!token) return null;

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (!decoded.id || decoded.role === "admin") return null;

    const user = await User.findById(decoded.id).select(
      "_id tokenVersion status role"
    );

    if (
      !user ||
      user.role !== "user" ||
      user.status !== "active" ||
      user.tokenVersion !== decoded.tokenVersion
    ) return null;

    return user;
  } catch {
    return null;
  }
};

const getFollowStatus = async (req, res) => {
  try {
    const { storeId } = req.params;
    if (!storeId || storeId.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Invalid store ID.",
      });
    }

    const [followerCount, user] = await Promise.all([
      MarketplaceFollow.countDocuments({ storeId }),
      getOptionalUser(req),
    ]);

    const isFollowing = user
      ? Boolean(await MarketplaceFollow.exists({
          user: user._id,
          storeId,
        }))
      : false;

    return res.json({
      success: true,
      followerCount,
      isFollowing,
    });
  } catch (error) {
    console.error("MARKETPLACE FOLLOW STATUS ERROR:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load follow status.",
    });
  }
};

const followStore = async (req, res) => {
  try {
    const { storeId } = req.params;

    if (!storeId || storeId.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Invalid store ID.",
      });
    }

    await MarketplaceFollow.updateOne(
      { user: req.user.id, storeId },
      { $setOnInsert: { user: req.user.id, storeId } },
      { upsert: true }
    );

    const followerCount = await MarketplaceFollow.countDocuments({ storeId });

    return res.json({
      success: true,
      followerCount,
      isFollowing: true,
    });
  } catch (error) {
    console.error("MARKETPLACE FOLLOW ERROR:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to follow store.",
    });
  }
};

const unfollowStore = async (req, res) => {
  try {
    const { storeId } = req.params;

    if (!storeId || storeId.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Invalid store ID.",
      });
    }

    await MarketplaceFollow.deleteOne({
      user: req.user.id,
      storeId,
    });

    const followerCount = await MarketplaceFollow.countDocuments({ storeId });

    return res.json({
      success: true,
      followerCount,
      isFollowing: false,
    });
  } catch (error) {
    console.error("MARKETPLACE UNFOLLOW ERROR:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to unfollow store.",
    });
  }
};

module.exports = {
  getFollowStatus,
  followStore,
  unfollowStore,
};
