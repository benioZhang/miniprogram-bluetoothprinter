/**
 * 图片处理工具类
 * 用于将图片转换为打印机可识别的位图指令
 */

/**
 * 将图片转换为位图数据
 * @param {string} imagePath 图片路径
 * @param {number} maxWidth 最大宽度（像素）
 * @param {number} maxHeight 最大高度（像素）
 * @returns {Promise<Object>} 返回包含位图数据和尺寸信息的对象
 */
function convertImageToBitmap(imagePath, maxWidth = 384, maxHeight = 800) {
  return new Promise((resolve, reject) => {
    wx.getImageInfo({
      src: imagePath,
      success: (res) => {
        const { width, height } = res;
        
        // 计算缩放比例
        let scale = 1;
        if (width > maxWidth) {
          scale = maxWidth / width;
        }
        if (height * scale > maxHeight) {
          scale = maxHeight / height;
        }
        
        const canvasWidth = Math.floor(width * scale);
        const canvasHeight = Math.floor(height * scale);
        
        // 创建canvas
        const query = wx.createSelectorQuery();
        query.select('#imageCanvas')
          .fields({ node: true, size: true })
          .exec((canvasRes) => {
            if (!canvasRes[0] || !canvasRes[0].node) {
              reject(new Error('无法获取canvas节点'));
              return;
            }
            
            const canvas = canvasRes[0].node;
            const ctx = canvas.getContext('2d');
            
            // 设置canvas尺寸
            canvas.width = canvasWidth;
            canvas.height = canvasHeight;
            
            // 绘制图片
            const img = canvas.createImage();
            img.onload = () => {
              ctx.drawImage(img, 0, 0, canvasWidth, canvasHeight);
              
              try {
                // 获取图像数据
                const imageData = ctx.getImageData(0, 0, canvasWidth, canvasHeight);
                const bitmapData = convertToBitmapData(imageData);
                
                resolve({
                  bitmapData: bitmapData,
                  width: canvasWidth,
                  height: canvasHeight,
                  bytesPerRow: Math.ceil(canvasWidth / 8)
                });
              } catch (error) {
                reject(error);
              }
            };
            
            img.onerror = () => {
              reject(new Error('图片加载失败'));
            };
            
            img.src = imagePath;
          });
      },
      fail: (error) => {
        reject(error);
      }
    });
  });
}

/**
 * 将图像数据转换为位图数据（1位单色）
 * @param {ImageData} imageData 图像数据
 * @returns {Uint8Array} 位图数据
 */
function convertToBitmapData(imageData) {
  const { data, width, height } = imageData;
  const bytesPerRow = Math.ceil(width / 8);
  const bitmapData = new Uint8Array(bytesPerRow * height);
  
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x += 8) {
      let byte = 0;
      
      for (let bit = 0; bit < 8; bit++) {
        if (x + bit < width) {
          const index = ((y * width) + (x + bit)) * 4;
          const r = data[index];
          const g = data[index + 1];
          const b = data[index + 2];
          
          // 转换为灰度值
          const gray = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
          
          // 阈值处理（128为阈值）
          if (gray < 128) {
            byte |= (1 << (7 - bit)); // 黑色像素
          }
        }
      }
      
      bitmapData[y * bytesPerRow + Math.floor(x / 8)] = byte;
    }
  }
  
  return bitmapData;
}

/**
 * 将位图数据转换为ESC/POS指令
 * @param {Uint8Array} bitmapData 位图数据
 * @param {number} width 图片宽度（像素）
 * @param {number} height 图片高度（像素）
 * @returns {Array} ESC/POS指令数组
 */
function bitmapToEscPos(bitmapData, width, height) {
  const bytesPerRow = Math.ceil(width / 8);
  const commands = [];
  
  // GS v 0 命令：打印光栅位图
  // 格式：GS v 0 m xL xH yL yH d1...dk
  // m = 0：正常模式，xL xH：水平方向字节数，yL yH：垂直方向点数
  
  for (let y = 0; y < height; y++) {
    const rowStart = y * bytesPerRow;
    const rowData = bitmapData.slice(rowStart, rowStart + bytesPerRow);
    
    // 每行的ESC/POS命令
    const xL = bytesPerRow & 0xFF;
    const xH = (bytesPerRow >> 8) & 0xFF;
    const yL = 1 & 0xFF; // 每次打印1行
    const yH = (1 >> 8) & 0xFF;
    
    commands.push(0x1d, 0x76, 0x30, 0x00, xL, xH, yL, yH);
    commands.push(...rowData);
  }
  
  return commands;
}

/**
 * 选择图片并转换
 * @returns {Promise<Object>} 返回处理后的图片信息
 */
function chooseAndProcessImage() {
  return new Promise((resolve, reject) => {
    wx.chooseImage({
      count: 1,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const imagePath = res.tempFilePaths[0];
        
        convertImageToBitmap(imagePath)
          .then(result => {
            resolve({
              imagePath: imagePath,
              bitmapData: result.bitmapData,
              width: result.width,
              height: result.height,
              bytesPerRow: result.bytesPerRow
            });
          })
          .catch(error => {
            reject(error);
          });
      },
      fail: (error) => {
        reject(error);
      }
    });
  });
}

module.exports = {
  convertImageToBitmap,
  convertToBitmapData,
  bitmapToEscPos,
  chooseAndProcessImage
};