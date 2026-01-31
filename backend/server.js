import swaggerUi from 'swagger-ui-express';
import express from 'express';
import yaml from 'yamljs';
import fs from 'fs';

const app = express();
const swaggerDocument = yaml.load('./docs/openapi.yaml');
const swaggerOptions = {
  explorer: true,
  customCss: '.swagger-ui .topbar { display: none }',
};

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument, swaggerOptions));

app.listen(5000, () => {
  console.log('Server started on port 5000');
});