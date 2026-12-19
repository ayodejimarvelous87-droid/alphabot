const express = require("express");
const router = express.Router();

const DeviceToken = require("../models/DeviceToken");
const Notification = require("../models/Notification");
const auth = require("../middleware/auth");

const {
  markRead,
  markAllRead
} = require("../controllers/notificationController");


// Save user device token
router.post("/register-token", auth, async (req,res)=>{
  try{
    const { token } = req.body;

    if(!token){
      return res.status(400).json({
        message:"Token required"
      });
    }

    const userType =
      req.user.role === "admin"
        ? "admin"
        : "user";

    await DeviceToken.findOneAndUpdate(
      { token },
      {
        token,
        phone:req.user.phone || null,
        userType
      },
      {
        upsert:true,
        returnDocument:"after"
      }
    );

    res.json({
      success:true,
      message:"Device registered"
    });

  }catch(error){
    res.status(500).json({
      message:error.message
    });
  }
});


// Get admin notifications
router.get("/admin", async(req,res)=>{
  try{

    const notifications = await Notification.find({
      phone:"admin"
    })
    .sort({
      createdAt:-1
    })
    .limit(50);

    res.json(notifications);

  }catch(error){

    res.status(500).json({
      message:error.message
    });

  }
});


// Get user notifications
router.get("/:phone", async(req,res)=>{
  try{

    const notifications = await Notification.find({
      phone:req.params.phone
    })
    .sort({
      createdAt:-1
    })
    .limit(50);

    res.json(notifications);

  }catch(error){

    res.status(500).json({
      message:error.message
    });

  }
});


// Get notification details
router.get("/detail/:id", async(req,res)=>{
  try{

    const notification = await Notification.findById(
      req.params.id
    ).populate("transactionId");

    if(!notification){
      return res.status(404).json({
        message:"Notification not found"
      });
    }

    res.json(notification);

  }catch(error){

    res.status(500).json({
      message:error.message
    });

  }
});


// Mark notification read
router.patch(
  "/read/:id",
  auth,
  markRead
);


// Mark all notifications read
router.patch(
  "/read-all/:phone",
  auth,
  markAllRead
);


module.exports = router;
