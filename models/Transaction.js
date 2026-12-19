const mongoose = require("mongoose");


const transactionSchema = new mongoose.Schema(
{

phone:{
type:String,
required:true
},

recipientPhone:{
type:String,
default:null
},


type:{
type:String,

enum:[
"fund",
"purchase",
"airtime",
    "data",
"airtime_cash",
"electricity",
"tv",
"betting",
"exam_pin",
"recharge_pin",
"withdrawal",
"recurring",
"refund",
"admin_credit",
"admin_debit",
"referral_reward",
"cashback",
"football_reward",
"bank_transfer",
"ab_coin_redemption"
],

required:true
},


direction:{
type:String,

enum:[
"credit",
"debit"
],

default:"debit"
},


amount:{
type:Number,
required:true
},


reference:{
type:String,
unique:true,
sparse:true
},

flutterwaveId:{
type:String,
unique:true,
sparse:true
},

flutterwaveReference:{
type:String,
default:null
},

vtuOrderId:{
type:String,
unique:true,
sparse:true
},

vtuRequestId:{
type:String,
unique:true,
sparse:true
},

vtuStatus:{
type:String,
default:null
},


providerResponse:{
type:Object,
default:null
},

service:{
type:String,
default:null
},

dataPlan:{
type:String,
default:null
},

dataPhone:{
type:String,
default:null
},

providerCost:{
type:Number,
default:null
},

providerServiceId:{
type:String,
default:null
},

providerPlanField:{
type:String,
default:null
},

providerPlanId:{
type:String,
default:null
},

network:{
type:String,
default:null
},

pin:{
type:String,
default:null
},


originalReference:{
type:String,
default:null
},

idempotencyKey:{
type:String,
unique:true,
sparse:true
},



walletCredited:{
  type:Boolean,
  default:false
},


notificationSent:{
  type:Boolean,
  default:false
},

emailSent:{
  type:Boolean,
  default:false
},



reason:{
type:String,
default:null
},


balanceBefore:{
type:Number,
default:0
},


balanceAfter:{
type:Number,
default:0
},


description:{
type:String,
required:true
},


status:{
type:String,
enum:[
"pending",
"processing",
"successful",
"failed",
"cancelled",
"refunded"
],
default:"successful"
}


},
{
timestamps:true
}
);


transactionSchema.index({
phone:1,
createdAt:-1
});



module.exports = mongoose.model(
"Transaction",
transactionSchema
);
