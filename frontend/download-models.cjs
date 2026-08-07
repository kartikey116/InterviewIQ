const fs = require('fs');
const https = require('https');
const path = require('path');

const BASE_URL = 'https://raw.githubusercontent.com/justadudewhohacks/face-api.js/master/weights';
const models = [
  'tiny_face_detector_model-weights_manifest.json',
  'tiny_face_detector_model-shard1'
];

const destDir = path.join(__dirname, 'public', 'models');
if (!fs.existsSync(destDir)) {
  fs.mkdirSync(destDir, { recursive: true });
}

models.forEach(model => {
  const fileUrl = `${BASE_URL}/${model}`;
  const destPath = path.join(destDir, model);
  
  https.get(fileUrl, (response) => {
    const file = fs.createWriteStream(destPath);
    response.pipe(file);
    file.on('finish', () => {
      file.close();
      console.log(`Downloaded ${model}`);
    });
  }).on('error', (err) => {
    console.error(`Error downloading ${model}:`, err.message);
  });
});
