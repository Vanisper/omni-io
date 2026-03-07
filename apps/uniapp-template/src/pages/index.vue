<script setup lang="ts">
definePage({
  tabBar: {
    text: '首页',
    index: -1,
  },
  style: {
    navigationBarTitleText: '首页',
    navigationStyle: 'custom',
  },
})

function goDemo() {
  uni.navigateTo({
    url: '/pages-demo/index',
  })
}

function goOmniPrinter() {
  uni.navigateTo({
    url: '/pages/omni-printer',
  })
}
</script>

<template>
  <view p-24rpx flex="~ col" gap-24rpx>
    <view text-34rpx font-bold>
      Omni-IO UniApp Demo
    </view>
    <button @click="goOmniPrinter">
      打开蓝牙打印页面
    </button>
    <button @click="goDemo">
      打开模板示例页面
    </button>
  </view>
</template>
