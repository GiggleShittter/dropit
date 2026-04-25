const express = require('express');
const multer = require('multer');
const { S3Client, PutObjectCommand, DeleteObjectCommand, ListObjectsV2Command } = require('@aws-sdk/client-s3');
const path = require('path');
const crypto = require('crypto');

const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 500 * 1024 * 1024 }
});

const s3 = new S3Client({
  region: 'us-east-005',
  endpoint: process.env.B2_ENDPOINT,
  credentials: {
    accessKeyId: process.env.B2_KEY_ID,
    secretAccessKey: process.env.B2_APP_KEY,
  },
});

const BUCKET = process.env.B2_BUCKET_NAME;
const PUBLIC_URL = process.env.B2_PUBLIC_URL?.replace(/\/$/, '');
const PASSWORD = process.env.UPLOAD_PASSWORD;

app.use(express.static('public'));
app.use(express.json());

function auth(req, res, next) {
  if (req.headers['x-password'] !== PASSWORD) return res.status(401).json({ error: 'Wrong password' });
  next();
}

app.post('/upload', auth, upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file provided' });
  const ext = path.extname(req.file.originalname);
  const key = Date.now() + '-' + crypto.randomBytes(6).toString('hex') + ext;
  try {
    await s3.send(new PutObjectCommand({
      Bucket: BUCKET,
      Key: key,
      Body: req.file.buffer,
      ContentType: req.file.mimetype,
    }));
    const url = PUBLIC_URL + '/' + key;
    res.json({ url, key, name: req.file.originalname, size: req.file.size });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Upload failed: ' + err.message });
  }
});

app.get('/files', auth, async (req, res) => {
  try {
    const data = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET }));
    const files = (data.Contents || []).map(obj => ({
      key: obj.Key,
      url: PUBLIC_URL + '/' + obj.Key,
      size: obj.Size,
      modified: obj.LastModified,
    }));
    res.json(files.reverse());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/files/:key', auth, async (req, res) => {
  try {
    await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: req.params.key }));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Running on port ${PORT}`));
