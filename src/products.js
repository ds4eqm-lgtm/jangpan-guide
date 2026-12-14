// 제품 목록 파일 (장판 구매 가이드)
// 장판 종류: 우드, 대리석 450, 대리석 600 (장판계산기 위에서 고름). 모델명이 바뀌면 name, code 만 고치면 됨
// image   tiles 폴더의 장판 무늬 이미지 (위아래 양옆으로 이음매 없이 반복되는 그림)
// board   장판계산기 배치 그림에 쓰는 작은 무늬 이미지
// width   그림 한 장 가로 실제 길이 mm
// height  그림 한 장 세로 실제 길이 mm
// pattern sheet 장판 (이어진 한 장, 줄눈 없음)
// short   장판계산기 종류 버튼에 쓰는 짧은 이름
// repeat  무늬 반복 길이 mm. 여러 줄을 이어 붙일 때 무늬를 맞추려고 2번째 줄부터 이 길이만큼 더 자름 (우드는 0)
// widths  이 장판이 나오는 폭 mm (없으면 아래 SHEET.widths 전부). 대리석은 1800폭만
// url     제품 판매 페이지 주소 (없으면 빈칸 "")
// 대리석 무늬 이미지(JM450, JM600)는 임시로 만든 그림 (정사각 2 x 2 칸). 실제 제품 사진이 오면 같은 이름으로 바꾸고 width, height 를 실제 크기로

window.CATEGORY_ORDER = ["장판"];
window.DEFAULT_ITEM = "JP2582";

window.PRODUCTS = [
  {
    name: "우드 장판",
    short: "우드",
    code: "JP2582",
    category: "장판",
    image: "tiles/JP2582.jpg",
    board: "tiles/JP2582_s.jpg",
    thumb: "thumbs/JP2582.jpg",
    width: 1500,
    height: 1077.8,
    pattern: "sheet",
    repeat: 0,
    url: ""
  },
  {
    name: "대리석 450 장판",
    short: "대리석 450",
    code: "JM450",
    category: "장판",
    image: "tiles/JM450.jpg",
    board: "tiles/JM450_s.jpg",
    thumb: "thumbs/JM450.jpg",
    width: 900,
    height: 900,
    pattern: "sheet",
    repeat: 450,
    widths: [1800],
    url: ""
  },
  {
    name: "대리석 600 장판",
    short: "대리석 600",
    code: "JM600",
    category: "장판",
    image: "tiles/JM600.jpg",
    board: "tiles/JM600_s.jpg",
    thumb: "thumbs/JM600.jpg",
    width: 1200,
    height: 1200,
    pattern: "sheet",
    repeat: 600,
    widths: [1800],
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
