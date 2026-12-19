/** Posts each mono input block to the main thread for push-to-talk capture. */
class PcmTapProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel && channel.length > 0) this.port.postMessage(channel.slice());
    return true;
  }
}

registerProcessor("pcm-tap", PcmTapProcessor);