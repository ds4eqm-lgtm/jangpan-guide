// 제품 목록 파일 (장판 구매 가이드)
// 장판은 1500폭 한 가지만. 모델명이 바뀌면 name, code 만 고치면 됨
// image   tiles 폴더의 장판 무늬 이미지 (위아래로 이음매 없이 반복되는 그림, 가로 = 장판 폭 1500mm 로 봄)
// board   장판계산기 배치 그림에 쓰는 작은 무늬 이미지
// width   그림 한 장 가로 실제 길이 mm (장판 폭)
// height  그림 한 장 세로 실제 길이 mm (이미지 비율로 계산)
// pattern sheet 장판 (이어진 한 장, 줄눈 없음)
// url     제품 판매 페이지 주소 (없으면 빈칸 "")

window.CATEGORY_ORDER = ["장판"];
window.DEFAULT_ITEM = "JP2582";

window.PRODUCTS = [
  {
    name: "1500폭 장판",
    code: "JP2582",
    category: "장판",
    image: "tiles/JP2582.jpg",
    board: "tiles/JP2582_s.jpg",
    thumb: "thumbs/JP2582.jpg",
    width: 1500,
    height: 1077.8,
    pattern: "sheet",
    url: ""
  }
];

// 장판 규격 (장판계산기)
window.SHEET = {
  rollW: 1500,   // 처음 고른 장판 폭 mm
  widths: [1500, 1800], // 장판계산기에서 고를 수 있는 폭 mm
  unit: 100      // 판매 단위 mm (10cm)
};

// 상단 가게 이름과 저장 사진 귀퉁이에 들어가는 문구
window.SHOP = {
  name: "새로고침",
  tagline: "장판 구매 가이드"
};
