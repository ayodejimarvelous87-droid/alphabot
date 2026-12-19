const ProductOverride = require("../models/ProductOverride");


// Save/update plan settings
const updateDataPrice = async(req,res)=>{

try{

const {id}=req.params;

const update = {
productId:id
};

const allowedFields = [
"provider",
"providerPlanId",
"network",
"category",
"name",
"datasize",
"validity",
"providerPrice",
"sellingPrice",
"active"
];

for(const field of allowedFields){

if(req.body[field] !== undefined){

update[field]=req.body[field];

}

}

if(req.body.sellingPrice !== undefined){

const sellingPrice =
Number(req.body.sellingPrice);

if(
!Number.isFinite(sellingPrice) ||
sellingPrice <= 0
){

return res.status(400).json({
message:"Invalid selling price"
});

}

update.sellingPrice =
sellingPrice;

update.priceOverridden =
true;

}


const override = await ProductOverride.findOneAndUpdate(
{
productId:id
},
{
$set:update
},
{
returnDocument:"after",
upsert:true
}
);


res.json({
message:"Plan updated",
override
});


}catch(error){

res.status(500).json({
message:error.message
});

}

};



// Get admin overrides
const getDataPrices = async(req,res)=>{

try{

const data = await ProductOverride.find();

res.json(data);


}catch(error){

res.status(500).json({
message:error.message
});

}

};



module.exports={
updateDataPrice,
getDataPrices
};
