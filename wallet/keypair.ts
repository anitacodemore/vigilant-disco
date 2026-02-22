/**
 * This script will generate a new .json secret key to guideSecret.json and log your wallet address.
 * 
 * First Update endpoint with your QuickNode HTTP Url from quicknode.com/endpoints.
 * Run ts-node wallet.ts
 * This script will perform 3 tasks: 
 * 1. Connect to the Solana Network (Make sure you replace `endpoint` with your Quicknode Endpoint URL).
 * 2. Generate a new Wallet Keypair.
 * 3. Write the Secret Key to a .json file. Format the key as an array of numbers. Use `fs` to export the array to a `.json` file.
 */

import { Keypair, Connection } from "@solana/web3.js";
import * as fs from 'node:fs';

//STEP 1 - Connect to Solana Network
const endpoint = 'https://devnet.helius-rpc.com/?api-key=61cc8843-f691-419c-86a2-ca23d79b425b'; //Replace with your RPC Endpoint
const solanaConnection = new Connection(endpoint);

//STEP 2 - Generate a New Solana Wallet
const keypair = Keypair.generate();
console.log(`Generated new KeyPair. Wallet PublicKey: `, keypair.publicKey.toString());

//STEP 3 - Write Wallet Secret Key to a .JSON
const secret_array = keypair.secretKey
    .toString() //convert secret key to string
    .split(',') //delimit string by commas and convert to an array of strings
    .map(value => Number(value)); //convert string values to numbers inside the array

const secret = JSON.stringify(secret_array); //Covert to JSON string

fs.writeFile('config/guideSecret.json', secret, 'utf8', function (err: NodeJS.ErrnoException | null) {
    if (err) throw err;
    console.log('Wrote secret key to config/guideSecret.json.');
});
