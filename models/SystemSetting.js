const mongoose = require("mongoose");


const systemSettingSchema = new mongoose.Schema({

  airtimeCashProfit:{
    type:Number,
    default:15
  },

  airtimeCashRate:{
    type:Number,
    default:80
  },


  withdrawalFeeRate:{
    type:Number,
    default:1
  },


  aiDailyLimit:{
    type:Number,
    default:20
  },













  airtimeProfit:{
    type:Number,
    default:20
  },

  dataProfit:{
    type:Number,
    default:50
  },


  // AB Coins
  abCoinsPer100Naira:{
    type:Number,
    default:0.2
  },

  abCoinsRedemptionTarget:{
    type:Number,
    default:1000
  },

  abCoinsRedemptionReward:{
    type:Number,
    default:200
  },


    providerMinimumBalance:{
      type:Number,
      default:500
    },

  electricityProfit:{
    type:Number,
    default:50
  },

  tvProfit:{
    type:Number,
    default:50
  },

  examPinProfit:{
    type:Number,
    default:50
  },

  bettingProfit:{
    type:Number,
    default:20
  },

  airtimeCashMode:{
    type:String,
    enum:["manual","automatic"],
    default:"manual"
  },


  maintenanceMode:{
    type:Boolean,
    default:false
  },

  announcement:{
    type:String,
    default:""
  },

  
  // Fraud and transaction limits

  dailyTransactionLimit:{
    type:Number,
    default:100000
  },

  dailyWithdrawalLimit:{
    type:Number,
    default:200000
  },

  dailyTransferLimit:{
    type:Number,
    default:500000
  },

  maxTransactionsPerDay:{
    type:Number,
    default:50
  },

  fraudVelocityWindow:{
    type:Number,
    default:5
  },

  maxTransactionsPerWindow:{
    type:Number,
    default:10
  },


  referralPercentage:{
    type:Number,
    default:1
  },



},
{
  timestamps:true
});


module.exports = mongoose.model(
  "SystemSetting",
  systemSettingSchema
);
