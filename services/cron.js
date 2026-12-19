const cron = require("node-cron");


const reconcileTransfers = require("./transferReconciliation");


const reconcileWallets = require("./walletReconciliationService");

const User = require("../models/User");





function startCron(){



/*
Wallet reconciliation
Runs every 6 hours
*/

cron.schedule("0 */6 * * *", async ()=>{

try{

await reconcileWallets();

}catch(error){

console.log(
"Wallet reconciliation cron error:",
error.message
);

}

});



/*
Bank transfer reconciliation
Runs every 2 minutes
*/

cron.schedule("*/2 * * * *", async ()=>{

try{

await reconcileTransfers();

}catch(error){

console.log(
"Transfer reconciliation cron error:",
error.message
);

}

});


console.log("Wallet reconciliation cron started");

}



module.exports = startCron;
