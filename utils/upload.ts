import { SOLANA_RPC } from "../config/config.js";
import { createUmi } from "@metaplex-foundation/umi-bundle-defaults";
import { irysUploader } from "@metaplex-foundation/umi-uploader-irys";
import { createGenericFile, createGenericFileFromJson } from "@metaplex-foundation/umi";
import { createSignerFromKeypair, signerIdentity } from "@metaplex-foundation/umi";
import { fromWeb3JsKeypair } from "@metaplex-foundation/umi-web3js-adapters";
import { Keypair } from "@solana/web3.js";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import secret from '../config/guideSecret.json' with { type: 'json' };

(async function () {
  try {
    // Check if cache.json exists and has uploadedUris
    let cache: any = {};
    try {
      const cacheContent = readFileSync("./config/cache.json", "utf-8");
      if (cacheContent.trim()) {
        cache = JSON.parse(cacheContent);
      }
    } catch (e) {
      // Cache doesn't exist or is invalid, continue with upload
    }

    // Skip if uploadedUris already exist in cache
    if (cache.uploadedUris && Object.keys(cache.uploadedUris).length > 0) {
      console.log("Uploaded URIs already found in cache.json, skipping upload...");
      console.log(`Found ${Object.keys(cache.uploadedUris).length} uploaded URIs in cache`);
      return;
    }

    const web3Keypair = Keypair.fromSecretKey(new Uint8Array(secret));
    
    console.log("Initializing UMI with Irys uploader for devnet...");
    
    // Create UMI instance first
    const umi = createUmi(SOLANA_RPC);
    
    // Convert web3.js keypair to UMI keypair and create signer
    const umiKeypair = fromWeb3JsKeypair(web3Keypair);
    const signer = createSignerFromKeypair(umi, umiKeypair);
    
    // Configure UMI with signer identity and Irys uploader
    umi.use(signerIdentity(signer))
      .use(
        irysUploader({
          address: "https://devnet.irys.xyz",
          providerUrl: SOLANA_RPC,
          timeout: 60000,
        })
      );
    
    console.log("UMI initialized with Irys uploader");
    console.log("Uploader identity:", umi.identity.publicKey.toString());

    const assetsDir = "./assets";
    const files = readdirSync(assetsDir);
    const imageFiles = files.filter((f) => f.endsWith(".png"));
    const jsonFiles = files.filter((f) => f.endsWith(".json") && f !== "collection.json");

    console.log(`Found ${imageFiles.length} images and ${jsonFiles.length} JSON files`);

    const uploadedUris: { [key: string]: string } = {};
    const batchSize = 10; // Upload 10 files at a time

    // Upload images in batches
    console.log("\nUploading images in batches...");
    const sortedImageFiles = imageFiles.sort((a, b) => {
      const numA = parseInt(a.replace(".png", "")) || 0;
      const numB = parseInt(b.replace(".png", "")) || 0;
      return numA - numB;
    });

    for (let i = 0; i < sortedImageFiles.length; i += batchSize) {
      const batch = sortedImageFiles.slice(i, i + batchSize);
      console.log(`\nUploading image batch ${Math.floor(i / batchSize) + 1} (${batch.length} files)...`);
      
      const genericFiles = batch.map((imageFile) => {
        const imagePath = join(assetsDir, imageFile);
        const imageBuffer = readFileSync(imagePath);
        const uint8Array = new Uint8Array(imageBuffer);
        return createGenericFile(uint8Array, imageFile, {
          contentType: "image/png",
        });
      });

      try {
        const uris = await Promise.all(
          genericFiles.map(file => umi.uploader.upload([file]).then(res => res[0]))
        );
        batch.forEach((imageFile, index) => {
          const uri = uris[index];
          if (uri) {
            uploadedUris[imageFile] = uri;
            console.log(`✓ ${imageFile} uploaded: ${uri}`);
          }
        });
      } catch (error: any) {
        console.error(`Error uploading batch:`, error.message);
        throw error;
      }
    }

    // Upload JSON metadata files in batches
    console.log("\nUploading JSON metadata files in batches...");
    const sortedJsonFiles = jsonFiles.sort((a, b) => {
      const numA = parseInt(a.replace(".json", "")) || 0;
      const numB = parseInt(b.replace(".json", "")) || 0;
      return numA - numB;
    });

    for (let i = 0; i < sortedJsonFiles.length; i += batchSize) {
      const batch = sortedJsonFiles.slice(i, i + batchSize);
      console.log(`\nUploading JSON batch ${Math.floor(i / batchSize) + 1} (${batch.length} files)...`);
      
      const genericFiles = batch.map((jsonFile) => {
        const jsonPath = join(assetsDir, jsonFile);
        const jsonData = JSON.parse(readFileSync(jsonPath, "utf-8"));
        
        // Update image URI in JSON if it references a local file
        if (jsonData.image && jsonData.image.endsWith(".png")) {
          jsonData.image = uploadedUris[jsonData.image] || jsonData.image;
        }
        
        // Update file URIs in properties
        if (jsonData.properties?.files) {
          jsonData.properties.files = jsonData.properties.files.map((file: any) => {
            if (file.uri && file.uri.endsWith(".png")) {
              return { ...file, uri: uploadedUris[file.uri] || file.uri };
            }
            return file;
          });
        }

        return createGenericFileFromJson(jsonData, jsonFile);
      });

      try {
        const uris = await Promise.all(
          genericFiles.map(file => umi.uploader.upload([file]).then(res => res[0]))
        );
        batch.forEach((jsonFile, index) => {
          const uri = uris[index];
          if (uri) {
            uploadedUris[jsonFile] = uri;
            console.log(`✓ ${jsonFile} uploaded: ${uri}`);
          }
        });
      } catch (error: any) {
        console.error(`Error uploading batch:`, error.message);
        throw error;
      }
    }

    // Upload collection.json if it exists
    const collectionPath = join(assetsDir, "collection.json");
    try {
      const collectionData = JSON.parse(readFileSync(collectionPath, "utf-8"));
      
      // Update collection image URI
      if (uploadedUris["collection.png"]) {
        collectionData.image = uploadedUris["collection.png"];
        // Also update properties.files URIs
        if (collectionData.properties?.files) {
          collectionData.properties.files = collectionData.properties.files.map((file: any) => ({
            ...file,
            uri: uploadedUris["collection.png"],
          }));
        }
      }
      
      console.log("\nUploading collection.json...");
      const collectionFile = createGenericFileFromJson(collectionData, "collection.json");
      const collectionUris = await umi.uploader.upload([collectionFile]);
      const collectionUri = collectionUris[0];
      if (collectionUri) {
        uploadedUris["collection.json"] = collectionUri;
        console.log(`✓ collection.json uploaded: ${collectionUri}`);
      }
    } catch (e) {
      console.log("No collection.json found, skipping...");
    }

    // Save uploaded URIs to cache
    cache.uploadedUris = uploadedUris;
    writeFileSync("./config/cache.json", JSON.stringify(cache, null, 2));

    console.log("\n✓ All assets uploaded successfully!");
    console.log("Uploaded URIs saved to cache.json");
  } catch (error: any) {
    console.error("Error uploading assets:", error.message);
    if (error.stack) {
      console.error(error.stack);
    }
    process.exit(1);
  }
})();

