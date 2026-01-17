const LAST_CONNECTED_DEVICE = 'last_connected_device'
const PrinterJobs = require('../../printer/printerjobs')
const printerUtil = require('../../printer/printerutil')

function inArray(arr, key, val) {
  for (let i = 0; i < arr.length; i++) {
    if (arr[i][key] === val) {
      return i
    }
  }
  return -1
}

// ArrayBuffer转16进度字符串示例
function ab2hex(buffer) {
  const hexArr = Array.prototype.map.call(
    new Uint8Array(buffer),
    function (bit) {
      return ('00' + bit.toString(16)).slice(-2)
    }
  )
  return hexArr.join(',')
}

function str2ab(str) {
  // Convert str to ArrayBuff and write to printer
  let buffer = new ArrayBuffer(str.length)
  let dataView = new DataView(buffer)
  for (let i = 0; i < str.length; i++) {
    dataView.setUint8(i, str.charAt(i).charCodeAt(0))
  }
  return buffer;
}

Page({
  data: {
    devices: [],
    connected: false,
    chs: [],
    printing: false,
    progress: 0,
    totalPackages: 0,
    sentPackages: 0,
    statusMessage: ''
  },
  onUnload() {
    this.closeBluetoothAdapter()
  },
  openBluetoothAdapter() {
    if (!wx.openBluetoothAdapter) {
      wx.showModal({
        title: '提示',
        content: '当前微信版本过低，无法使用该功能，请升级到最新微信版本后重试。'
      })
      return
    }
    wx.openBluetoothAdapter({
      success: (res) => {
        console.log('openBluetoothAdapter success', res)
        this.startBluetoothDevicesDiscovery()
      },
      fail: (res) => {
        console.log('openBluetoothAdapter fail', res)
        if (res.errCode === 10001) {
          wx.showModal({
            title: '错误',
            content: '未找到蓝牙设备, 请打开蓝牙后重试。',
            showCancel: false
          })
          wx.onBluetoothAdapterStateChange((res) => {
            console.log('onBluetoothAdapterStateChange', res)
            if (res.available) {
              // 取消监听，否则stopBluetoothDevicesDiscovery后仍会继续触发onBluetoothAdapterStateChange，
              // 导致再次调用startBluetoothDevicesDiscovery
              wx.onBluetoothAdapterStateChange(() => {
              });
              this.startBluetoothDevicesDiscovery()
            }
          })
        }
      }
    })
    wx.onBLEConnectionStateChange((res) => {
      // 该方法回调中可以用于处理连接意外断开等异常情况
      console.log('onBLEConnectionStateChange', `device ${res.deviceId} state has changed, connected: ${res.connected}`)
      this.setData({
        connected: res.connected
      })
      if (!res.connected) {
        wx.showModal({
          title: '错误',
          content: '蓝牙连接已断开',
          showCancel: false
        })
      }
    });
  },
  getBluetoothAdapterState() {
    wx.getBluetoothAdapterState({
      success: (res) => {
        console.log('getBluetoothAdapterState', res)
        if (res.discovering) {
          this.onBluetoothDeviceFound()
        } else if (res.available) {
          this.startBluetoothDevicesDiscovery()
        }
      }
    })
  },
  startBluetoothDevicesDiscovery() {
    if (this._discoveryStarted) {
      return
    }
    this._discoveryStarted = true
    wx.startBluetoothDevicesDiscovery({
      success: (res) => {
        console.log('startBluetoothDevicesDiscovery success', res)
        this.onBluetoothDeviceFound()
      },
      fail: (res) => {
        console.log('startBluetoothDevicesDiscovery fail', res)
      }
    })
  },
  stopBluetoothDevicesDiscovery() {
    wx.stopBluetoothDevicesDiscovery({
      complete: () => {
        console.log('stopBluetoothDevicesDiscovery')
        this._discoveryStarted = false
      }
    })
  },
  onBluetoothDeviceFound() {
    wx.onBluetoothDeviceFound((res) => {
      res.devices.forEach(device => {
        if (!device.name && !device.localName) {
          return
        }
        const foundDevices = this.data.devices
        const idx = inArray(foundDevices, 'deviceId', device.deviceId)
        const data = {}
        if (idx === -1) {
          data[`devices[${foundDevices.length}]`] = device
        } else {
          data[`devices[${idx}]`] = device
        }
        this.setData(data)
      })
    })
  },
  createBLEConnection(e) {
    const ds = e.currentTarget.dataset
    const deviceId = ds.deviceId
    const name = ds.name
    this._createBLEConnection(deviceId, name)
  },
  _createBLEConnection(deviceId, name) {
    wx.showLoading()
    wx.createBLEConnection({
      deviceId,
      success: () => {
        console.log('createBLEConnection success');
        this.setData({
          connected: true,
          name,
          deviceId,
        })
        this.getBLEDeviceServices(deviceId)
        wx.setStorage({
          key: LAST_CONNECTED_DEVICE,
          data: name + ':' + deviceId
        })
      },
      complete() {
        wx.hideLoading()
      },
      fail: (res) => {
        console.log('createBLEConnection fail', res)
      }
    })
    this.stopBluetoothDevicesDiscovery()
  },
  closeBLEConnection() {
    wx.closeBLEConnection({
      deviceId: this.data.deviceId
    })
    this.setData({
      connected: false,
      chs: [],
      canWrite: false,
    })
  },
  getBLEDeviceServices(deviceId) {
    wx.getBLEDeviceServices({
      deviceId,
      success: (res) => {
        console.log('getBLEDeviceServices', res)
        for (let i = 0; i < res.services.length; i++) {
          if (res.services[i].isPrimary) {
            this.getBLEDeviceCharacteristics(deviceId, res.services[i].uuid)
            return
          }
        }
      }
    })
  },
  getBLEDeviceCharacteristics(deviceId, serviceId) {
    wx.getBLEDeviceCharacteristics({
      deviceId,
      serviceId,
      success: (res) => {
        console.log('getBLEDeviceCharacteristics success', res.characteristics)
        // 这里会存在特征值是支持write，写入成功但是没有任何反应的情况
        // 只能一个个去试
        for (let i = 0; i < res.characteristics.length; i++) {
          const item = res.characteristics[i]
          if (item.properties.write) {
            this.setData({
              canWrite: true
            })
            this._deviceId = deviceId
            this._serviceId = serviceId
            this._characteristicId = item.uuid
            break;
          }
        }
      },
      fail(res) {
        console.error('getBLEDeviceCharacteristics', res)
      }
    })
  },
  writeBLECharacteristicValue() {
    let printerJobs = new PrinterJobs();
    printerJobs
      .print('2018年12月5日17:34')
      .print(printerUtil.fillLine())
      .setAlign('ct')
      .setSize(2, 2)
      .print('#20饿了么外卖')
      .setSize(1, 1)
      .print('切尔西Chelsea')
      .setSize(2, 2)
      .print('在线支付(已支付)')
      .setSize(1, 1)
      .print('订单号：5415221202244734')
      .print('下单时间：2017-07-07 18:08:08')
      .setAlign('lt')
      .print(printerUtil.fillAround('一号口袋'))
      .print(printerUtil.inline('意大利茄汁一面 * 1', '15'))
      .print(printerUtil.fillAround('其他'))
      .print('餐盒费：1')
      .print('[赠送康师傅冰红茶] * 1')
      .print(printerUtil.fillLine())
      .setAlign('rt')
      .print('原价：￥16')
      .print('总价：￥16')
      .setAlign('lt')
      .print(printerUtil.fillLine())
      .print('备注')
      .print("无")
      .print(printerUtil.fillLine())
      .println();

    let buffer = printerJobs.buffer();
    console.log('ArrayBuffer', 'length: ' + buffer.byteLength, ' hex: ' + ab2hex(buffer));
    this._sendBuffer(buffer);
  },

  // 发送Buffer数据并显示进度
  _sendBuffer(buffer) {
    const maxChunk = 20;
    const delay = 20;
    const length = buffer.byteLength;
    const totalPackages = Math.ceil(length / maxChunk);
    
    console.log('=== 分包发送开始 ===');
    console.log('总长度:', length, '字节');
    console.log('分包大小:', maxChunk, '字节');
    console.log('总包数:', totalPackages);
    
    this.setData({
      printing: true,
      totalPackages: totalPackages,
      sentPackages: 0,
      progress: 0,
      statusMessage: '正在传输[0/' + totalPackages + ']'
    });
    
    for (let i = 0, j = 0; i < length; i += maxChunk, j++) {
      let subPackage = buffer.slice(i, i + maxChunk <= length ? (i + maxChunk) : length);
      
      // 打印分包信息
      const subPackageArray = Array.from(new Uint8Array(subPackage));
      console.log(`分包 ${j + 1}/${totalPackages} (${subPackageArray.length}字节):`, 
        subPackageArray.map(b => '0x' + b.toString(16).padStart(2, '0')).join(' '));
      
      setTimeout(this._writeBLECharacteristicValueWithProgress, j * delay, subPackage, j + 1, totalPackages);
    }
  },

  // 带进度的蓝牙写入
  _writeBLECharacteristicValueWithProgress(buffer, packageNumber, totalPackages) {
    wx.writeBLECharacteristicValue({
      deviceId: this._deviceId,
      serviceId: this._serviceId,
      characteristicId: this._characteristicId,
      value: buffer,
      success: (res) => {
        console.log(`分包 ${packageNumber}/${totalPackages} 发送成功`);
        this.setData({
          sentPackages: packageNumber,
          progress: Math.round((packageNumber / totalPackages) * 100),
          statusMessage: '正在传输[' + packageNumber + '/' + totalPackages + ']'
        });
        
        if (packageNumber === totalPackages) {
          console.log('=== 分包发送完成 ===');
          setTimeout(() => {
            this.setData({
              printing: false,
              statusMessage: '打印指令发送成功'
            });
            // 3秒后清除状态信息
            setTimeout(() => {
              this.setData({
                statusMessage: ''
              });
            }, 3000);
          }, 500);
        }
      },
      fail: (res) => {
        console.log(`分包 ${packageNumber}/${totalPackages} 发送失败:`, res);
        this.setData({
          printing: false,
          statusMessage: '打印失败'
        });
      }
    });
  },
  _writeBLECharacteristicValue(buffer) {
    wx.writeBLECharacteristicValue({
      deviceId: this._deviceId,
      serviceId: this._serviceId,
      characteristicId: this._characteristicId,
      value: buffer,
      success(res) {
        console.log('writeBLECharacteristicValue success', res)
      },
      fail(res) {
        console.log('writeBLECharacteristicValue fail', res)
      }
    })
  },
  closeBluetoothAdapter() {
    wx.closeBluetoothAdapter()
    this._discoveryStarted = false
  },
  onLoad(options) {
    const lastDevice = wx.getStorageSync(LAST_CONNECTED_DEVICE);
    this.setData({
      lastDevice: lastDevice
    })
  },
  createBLEConnectionWithDeviceId(e) {
    // 小程序在之前已有搜索过某个蓝牙设备，并成功建立连接，可直接传入之前搜索获取的 deviceId 直接尝试连接该设备
    const device = this.data.lastDevice
    if (!device) {
      return
    }
    const index = device.indexOf(':');
    const name = device.substring(0, index);
    const deviceId = device.substring(index + 1, device.length);
    console.log('createBLEConnectionWithDeviceId', name + ':' + deviceId)
    wx.openBluetoothAdapter({
      success: (res) => {
        console.log('openBluetoothAdapter success', res)
        this._createBLEConnection(deviceId, name)
      },
      fail: (res) => {
        console.log('openBluetoothAdapter fail', res)
        if (res.errCode === 10001) {
          wx.showModal({
            title: '错误',
            content: '未找到蓝牙设备, 请打开蓝牙后重试。',
            showCancel: false
          })
          wx.onBluetoothAdapterStateChange((res) => {
            console.log('onBluetoothAdapterStateChange', res)
            if (res.available) {
              // 取消监听
              wx.onBluetoothAdapterStateChange(() => {
              });
              this._createBLEConnection(deviceId, name)
            }
          })
        }
      }
    })
  },

  // 选择图片并打印
  chooseImageAndPrint() {
    wx.chooseImage({
      count: 1,
      sizeType: ['original', 'compressed'],
      sourceType: ['album'],
      success: (res) => {
        const tempFilePath = res.tempFilePaths[0];
        this._convertImageToBitmap(tempFilePath);
      },
      fail: (res) => {
        console.log('chooseImage fail', res);
        wx.showToast({
          title: '选择图片失败',
          icon: 'none'
        });
      }
    });
  },

  // 将图片转换为位图
  _convertImageToBitmap(imagePath) {
    wx.getImageInfo({
      src: imagePath,
      success: (res) => {
        const canvas = wx.createCanvasContext('printCanvas');
        const canvasWidth = 384; // 58mm纸宽对应的像素宽度
        const scale = canvasWidth / res.width;
        const canvasHeight = Math.round(res.height * scale);
        
        canvas.drawImage(imagePath, 0, 0, canvasWidth, canvasHeight);
        canvas.draw(false, () => {
          wx.canvasGetImageData({
            canvasId: 'printCanvas',
            x: 0,
            y: 0,
            width: canvasWidth,
            height: canvasHeight,
            success: (imageData) => {
              this._convertToBitmap(imageData, canvasWidth, canvasHeight);
            },
            fail: (res) => {
              console.log('canvasGetImageData fail', res);
              wx.showToast({
                title: '图片转换失败',
                icon: 'none'
              });
            }
          });
        });
      },
      fail: (res) => {
        console.log('getImageInfo fail', res);
        wx.showToast({
          title: '获取图片信息失败',
          icon: 'none'
        });
      }
    });
  },

  // 将图片数据转换为打印机可识别的位图
  _convertToBitmap(imageData, width, height) {
    const pixels = imageData.data;
    const bitmap = new Uint8Array(Math.ceil(width * height / 8));
    
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const pixelIndex = (y * width + x) * 4;
        const r = pixels[pixelIndex];
        const g = pixels[pixelIndex + 1];
        const b = pixels[pixelIndex + 2];
        const a = pixels[pixelIndex + 3];
        
        // 转换为黑白（阈值128）
        const gray = (r * 0.299 + g * 0.587 + b * 0.114) * (a / 255);
        const isBlack = gray < 128;
        
        if (isBlack) {
          const byteIndex = Math.floor((y * width + x) / 8);
          const bitIndex = 7 - ((y * width + x) % 8);
          bitmap[byteIndex] |= (1 << bitIndex);
        }
      }
    }
    
    // 创建打印任务
    const printerJobs = new PrinterJobs();
    printerJobs.setAlign('ct').printImage(bitmap.buffer, width, height).println();
    
    const buffer = printerJobs.buffer();
    this._sendBuffer(buffer);
  },

  // 打印二维码测试
  printQRCodeTest() {
    const printerJobs = new PrinterJobs();
    printerJobs.setAlign('ct').printQRCode('https://www.example.com', 6).println();
    
    const buffer = printerJobs.buffer();
    this._sendBuffer(buffer);
  }
})