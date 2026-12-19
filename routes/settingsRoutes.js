const express = require("express");
const router = express.Router();

const SystemSetting = require("../models/SystemSetting");


router.get("/", async(req,res)=>{

try{

const setting =
await SystemSetting.findOne() ||
await SystemSetting.create({});


res.json({
  withdrawalFeeRate: setting.withdrawalFeeRate,
  providerMinimumBalance: setting.providerMinimumBalance,

  referralPercentage: setting.referralPercentage,

  // AB Coins
  abCoinsPer100Naira: setting.abCoinsPer100Naira,
  abCoinsRedemptionTarget: setting.abCoinsRedemptionTarget,
  abCoinsRedemptionReward: setting.abCoinsRedemptionReward
});


}catch(error){

res.status(500).json({
message:"Unable to load settings"
});

}

});


module.exports = router;
