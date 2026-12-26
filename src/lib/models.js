export const WASM='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'

const M='https://storage.googleapis.com/mediapipe-models/'

export const MP={
  objects:M+'object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite',
  gestures:M+'gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task'
}

export const clsId=q=>q==='high'
  ?'Xenova/vit-base-patch16-224'
  :'Xenova/mobilevit-small'

export const ANALYZER_MODELS={
  detector:'https://huggingface.co/unileon-robotics/YOLO26-ONNX/resolve/main/yolo26n.onnx',
  mobileclip:'Xenova/mobileclip_s0'
}

export const ANALYZER_IDS={
  detector:'analyzer:yolo26n'
}

export const MOBILECLIP_ID='analyzer:mobileclip'
export const YOLO_CACHE='lens-analyzer'

export const LAB_MODELS={
  yolo:ANALYZER_IDS.detector,
  mobileclip:MOBILECLIP_ID
}
