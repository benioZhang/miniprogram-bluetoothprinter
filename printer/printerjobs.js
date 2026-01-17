const commands = require('commands');
const TextEncoder = require('text-encoding/index').TextEncoder;

const printerJobs = function () {
  this._queue = Array.from(commands.HARDWARE.HW_INIT);
  this._encoder = new TextEncoder("gb2312", {NONSTANDARD_allowLegacyEncoding: true});
  this._enqueue = function (cmd) {
    this._queue.push.apply(this._queue, cmd);
  }
};

/**
 * 增加打印内容
 * @param  {string} content  文字内容
 */
printerJobs.prototype.text = function (content) {
  if (content) {
    let uint8Array = this._encoder.encode(content);
    let encoded = Array.from(uint8Array);
    this._enqueue(encoded);
  }
  return this;
};

/**
 * 打印文字
 * @param  {string} content  文字内容
 */
printerJobs.prototype.print = function (content) {
  this.text(content);
  this._enqueue(commands.LF);
  return this;
};

/**
 * 打印文字并换行
 * @param  {string}  content  文字内容
 */
printerJobs.prototype.println = function (content = '') {
  return this.print(content + commands.EOL);
};

/**
 * 设置对齐方式
 * @param {string} align 对齐方式 LT/CT/RT
 */
printerJobs.prototype.setAlign = function (align) {
  this._enqueue(commands.TEXT_FORMAT['TXT_ALIGN_' + align.toUpperCase()]);
  return this;
};

/**
 * 设置字体
 * @param  {string} family A/B/C
 */
printerJobs.prototype.setFont = function (family) {
  this._enqueue(commands.TEXT_FORMAT['TXT_FONT_' + family.toUpperCase()]);
  return this;
};

/**
 * 设定字体尺寸
 * @param  {number} width 字体宽度 1~2
 * @param  {number} height 字体高度 1~2
 */
printerJobs.prototype.setSize = function (width, height) {
  if (2 >= width && 2 >= height) {
    this._enqueue(commands.TEXT_FORMAT.TXT_NORMAL);
    if (2 === width && 2 === height) {
      this._enqueue(commands.TEXT_FORMAT.TXT_4SQUARE);
    } else if (1 === width && 2 === height) {
      this._enqueue(commands.TEXT_FORMAT.TXT_2HEIGHT);
    } else if (2 === width && 1 === height) {
      this._enqueue(commands.TEXT_FORMAT.TXT_2WIDTH);
    }
  }
  return this;
};

/**
 * 设定字体是否加粗
 * @param  {boolean} bold
 */
printerJobs.prototype.setBold = function (bold) {
  if (typeof bold !== 'boolean') {
    bold = true;
  }
  this._enqueue(bold ? commands.TEXT_FORMAT.TXT_BOLD_ON : commands.TEXT_FORMAT.TXT_BOLD_OFF);
  return this;
};

/**
 * 设定是否开启下划线
 * @param  {boolean} underline
 */
printerJobs.prototype.setUnderline = function (underline) {
  if (typeof underline !== 'boolean') {
    underline = true;
  }
  this._enqueue(underline ? commands.TEXT_FORMAT.TXT_UNDERL_ON : commands.TEXT_FORMAT.TXT_UNDERL_OFF);
  return this;
};

/**
 * 设置行间距为 n 点行,默认值行间距是 30 点
 * @param {number} n 0≤n≤255
 */
printerJobs.prototype.setLineSpacing = function (n) {
  if (n === undefined || n === null) {
    this._enqueue(commands.LINE_SPACING.LS_DEFAULT);
  } else {
    this._enqueue(commands.LINE_SPACING.LS_SET);
    this._enqueue([n]);
  }
  return this;
};

/**
 * 打印空行
 * @param {number} n
 */
printerJobs.prototype.lineFeed = function (n = 1) {
  return this.print(new Array(n).fill(commands.EOL).join(''));
};

/**
 *  设置字体颜色，需要打印机支持
 *  @param  {number} color - 0 默认颜色黑色 1 红色
 */
printerJobs.prototype.setColor = function (color) {
  this._enqueue(commands.COLOR[color === 1 ? 1 : 0]);
  return this;
};

/**
 * https://support.loyverse.com/hardware/printers/use-the-beeper-in-a-escpos-printers
 * 蜂鸣警报，需要打印机支持
 * @param  {number} n    蜂鸣次数,1-9
 * @param  {number} t 蜂鸣长短,1-9
 */
printerJobs.prototype.beep = function (n, t) {
  this._enqueue(commands.BEEP);
  this._enqueue([n, t]);
  return this;
};

/**
 * 打印二维码（QR Code）
 * 
 * ESC/POS二维码打印完整流程：
 * 1. 设置二维码模块大小
 * 2. 设置错误纠正等级  
 * 3. 存储二维码数据到打印机缓存
 * 4. 执行二维码打印
 * 5. 换行
 * 
 * @param {string} content - 要编码到二维码中的文本内容
 * @param {number} moduleSize - 二维码模块大小，范围1-16，默认6
 *                          数值越大，二维码尺寸越大
 *                          推荐值：4-8（适合58mm打印机）
 * @param {string} errorLevel - 错误纠正等级，可选值：
 *                          'L' - Low (约7%纠错能力)
 *                          'M' - Medium (约15%纠错能力，默认)
 *                          'Q' - Quartile (约25%纠错能力)  
 *                          'H' - High (约30%纠错能力)
 * 
 * @returns {printerJobs} 返回this，支持链式调用
 * 
 * @example
 * // 打印默认大小的二维码
 * printerJobs.qrcode('https://github.com/your-repo');
 * 
 * @example
 * // 打印大尺寸、高纠错等级的二维码
 * printerJobs.qrcode('Hello World', 8, 'H');
 * 
 * @example
 * // 链式调用
 * printerJobs
 *   .setAlign('ct')
 *   .print('扫码关注')
 *   .qrcode('https://your-website.com', 6, 'M')
 *   .lineFeed(2);
 */
printerJobs.prototype.qrcode = function (content, moduleSize = 6, errorLevel = 'M') {
  // 参数验证和处理
  if (!content || typeof content !== 'string') {
    console.error('二维码内容不能为空且必须是字符串');
    return this;
  }
  
  // 错误纠正等级映射：字符到ESC/POS代码
  const errorLevelMap = {
    'L': 48,  // 7%纠错能力
    'M': 49,  // 15%纠错能力（推荐值）
    'Q': 50,  // 25%纠错能力
    'H': 51   // 30%纠错能力
  };
  
  // 获取错误纠正等级代码，默认为M（中等）
  const errorLevelCode = errorLevelMap[errorLevel.toUpperCase()] || 49;
  
  // 内容长度检查（ESC/POS通常限制在7084字节以内）
  if (content.length > 2000) {
    console.warn(`二维码内容长度 ${content.length} 超过推荐值，可能导致打印失败`);
  }
  
  console.log('=== ESC/POS二维码打印参数 ===');
  console.log(`内容: "${content}"`);
  console.log(`内容长度: ${content.length} 字符`);
  console.log(`模块大小: ${moduleSize}`);
  console.log(`错误纠正等级: ${errorLevel} (代码: ${errorLevelCode})`);
  
  // ESC/POS二维码打印标准流程
  console.log('=== 开始生成二维码ESC/POS指令 ===');
  
  // 步骤1：设置二维码模块大小
  console.log('步骤1：设置模块大小');
  const sizeCmd = commands.QR_CODE.QR_MODULE_SIZE(moduleSize);
  console.log(`模块大小指令: ${sizeCmd.map(b => '0x' + b.toString(16).toUpperCase().padStart(2, '0')).join(' ')}`);
  this._enqueue(sizeCmd);
  
  // 步骤2：设置错误纠正等级
  console.log('步骤2：设置错误纠正等级');
  const levelCmd = commands.QR_CODE.QR_ERROR_LEVEL(errorLevelCode);
  console.log(`纠错等级指令: ${levelCmd.map(b => '0x' + b.toString(16).toUpperCase().padStart(2, '0')).join(' ')}`);
  this._enqueue(levelCmd);
  
  // 步骤3：存储二维码数据到打印机缓存
  console.log('步骤3：存储二维码数据');
  const dataCmd = commands.QR_CODE.QR_STORE_DATA(content);
  console.log(`数据存储指令长度: ${dataCmd.length} 字节`);
  console.log(`数据存储指令: ${dataCmd.slice(0, 8).map(b => '0x' + b.toString(16).toUpperCase().padStart(2, '0')).join(' ')}...`);
  this._enqueue(dataCmd);
  
  // 步骤4：执行二维码打印
  console.log('步骤4：执行二维码打印');
  const printCmd = commands.QR_CODE.QR_PRINT;
  console.log(`打印指令: ${printCmd.map(b => '0x' + b.toString(16).toUpperCase().padStart(2, '0')).join(' ')}`);
  this._enqueue(printCmd);
  
  // 步骤5：换行，确保后续内容位置正确
  console.log('步骤5：添加换行');
  console.log(`换行指令: 0x${commands.LF[0].toString(16).toUpperCase()}`);
  this._enqueue(commands.LF);
  
  console.log('=== 二维码ESC/POS指令生成完成 ===');
  
  return this;
};

/**
 * 打印位图
 * @param {Uint8Array} bitmapData 位图数据
 * @param {number} width 图片宽度（像素）
 * @param {number} height 图片高度（像素）
 */
printerJobs.prototype.bitmap = function (bitmapData, width, height) {
  const imageUtil = require('../utils/imageutil');
  const commands = imageUtil.bitmapToEscPos(bitmapData, width, height);
  this._enqueue(commands);
  // 换行
  this._enqueue(commands.LF);
  return this;
};

/**
 * 清空任务
 */
printerJobs.prototype.clear = function () {
  this._queue = Array.from(commands.HARDWARE.HW_INIT);
  return this;
};

/**
 * 返回ArrayBuffer
 */
printerJobs.prototype.buffer = function () {
  return new Uint8Array(this._queue).buffer;
};

module.exports = printerJobs;