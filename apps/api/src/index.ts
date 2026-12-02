import express from 'express';

// Khung tối thiểu của T0-03. BE-01 thay bằng khởi động có kiểm tra env, pool MySQL và tắt có thứ tự.
const app = express();
app.get('/api/v1/health', (_req, res) => {
  res.json({ status: 'ok' });
});

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => console.info(`API: http://localhost:${port}/api/v1/health`));
