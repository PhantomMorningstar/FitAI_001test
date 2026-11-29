const express = require('express');
const path = require('path');
const config = require('./config');
const pageRoutes = require('./routes/page.routes');
const apiRoutes = require('./routes/api.routes');
const { notFound, errorHandler } = require('./middleware/error.middleware');
const { productionSecurity } = require('./middleware/production-security.middleware');

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.set('views', config.viewsDir);

app.use((req, res, next) => {
  res.locals.firebaseWebConfig = config.firebaseWebConfig;
  next();
});
app.use(productionSecurity);
app.use(express.urlencoded({ extended: false }));
app.use(
  '/vendor/onnxruntime-web',
  express.static(path.join(config.rootDir, 'node_modules', 'onnxruntime-web', 'dist'), {
    fallthrough: false,
    index: false,
    maxAge: '1d'
  })
);
app.use(express.static(config.publicDir));

app.get('/healthz', (req, res) => res.json({
  status: 'ok',
  release: process.env.APP_RELEASE || 'development'
}));
app.get('/readyz', (req, res) => {
  const errors = config.validateProductionConfig(process.env);
  const ready = errors.length === 0;
  return res.status(ready ? 200 : 503).json({
    status: ready ? 'ready' : 'not_ready',
    ...(ready ? {} : { errors }),
    release: process.env.APP_RELEASE || 'development'
  });
});
app.use('/api', apiRoutes);
app.use('/', pageRoutes);
app.use(notFound);
app.use(errorHandler);

module.exports = app;
