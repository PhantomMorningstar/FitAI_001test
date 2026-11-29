const config = require('../config');
const { recognizeFood } = require('../services/food-vision.service');

const recognize = async (req, res) => {
  try {
    const result = await recognizeFood({
      imageDataUrl: req.body.imageDataUrl,
      servingGrams: req.body.servingGrams,
      servingAmount: req.body.servingAmount,
      servingUnit: req.body.servingUnit,
      objectDetectionUsed: req.body.objectDetectionUsed,
      objectCounts: req.body.objectCounts,
      apiKey: config.geminiApiKey,
      model: config.geminiVisionModel,
      foodDataCentralApiKey: config.foodDataCentralApiKey
    });
    return res.json(result);
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      error: error.message || 'Không thể phân tích ảnh này. Hãy thử ảnh khác hoặc thử lại sau.'
    });
  }
};

module.exports = { recognize };
