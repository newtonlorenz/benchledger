/** The written files: firmware, a wiring note, a cutting plan and two tables. */

export const FIRMWARE = `// Plant waterer, control board v1
// XIAO ESP32-C3 on a 12 V board with a logic-level transistor for the pump.
// Everything it needs is on the board. It does not join a network.

const int SOIL = D0;    // capacitive sensor, higher reading means drier soil
const int PUMP = D2;    // gate of Q1, high runs the pump
const int FLOAT = D3;   // optional switch in the tank, low when the tank is empty
const int LED = D10;    // blinks when it wants something

// Measured in the tomato pot. Measure again with every new sensor.
const int DRY = 2850;
const int WET = 1180;

const int START_BELOW = 35;                        // percent
const int STOP_ABOVE = 60;                         // percent
const unsigned long PUMP_BURST = 4000;             // about 55 ml
const unsigned long SOAK = 90000;                  // let the water spread before reading again
const int MOST_BURSTS = 8;                         // never more than about half a litre in one go
const unsigned long BETWEEN_CHECKS = 20UL * 60000;

int moisture() {
  long sum = 0;
  for (int i = 0; i < 16; i++) {
    sum += analogRead(SOIL);
    delay(5);
  }
  return constrain(map(sum / 16, DRY, WET, 0, 100), 0, 100);
}

bool tankIsEmpty() {
  return digitalRead(FLOAT) == LOW;
}

void blink(int times) {
  for (int i = 0; i < times; i++) {
    digitalWrite(LED, HIGH);
    delay(120);
    digitalWrite(LED, LOW);
    delay(180);
  }
}

void setup() {
  digitalWrite(PUMP, LOW);
  pinMode(PUMP, OUTPUT);
  pinMode(LED, OUTPUT);
  pinMode(FLOAT, INPUT_PULLUP);
  Serial.begin(115200);
  blink(2);
}

void loop() {
  int now = moisture();
  Serial.printf("moisture %d%%\\n", now);

  if (now < START_BELOW) {
    for (int burst = 0; burst < MOST_BURSTS && now < STOP_ABOVE; burst++) {
      if (tankIsEmpty()) {
        blink(6);
        break;
      }
      digitalWrite(PUMP, HIGH);
      delay(PUMP_BURST);
      digitalWrite(PUMP, LOW);
      delay(SOAK);
      now = moisture();
      Serial.printf("after burst %d: %d%%\\n", burst + 1, now);
    }
  }
  delay(BETWEEN_CHECKS);
}
`;

export const WIRING = `# Wiring the plant waterer

Unplug the 12 V supply before you touch anything in the box.

| Socket on the board | Wire | Goes to |
| --- | --- | --- |
| J1, 12 V in | red to +, black to - | 12 V supply, 2 A, through the cable gland |
| J2, pump | red to +, blue to - | Pump, either way round. Swap the wires if it runs backwards |
| J3, soil sensor | yellow signal, black ground, red 3.3 V | Soil sensor in the pot |

## Before the first start

1. Set the voltage converter to **5.0 V** with the ESP32 out of its socket. It comes from the shop set to anything.
2. Check that D1 has its stripe towards +12 V. Backwards, it is a short circuit as soon as the pump starts.
3. Plug in USB only, open the serial monitor at 115200, and dip the sensor in a glass of water. The reading should drop below 1300.
4. Then connect 12 V and let the pump run into a measuring jug.

## Leave some slack

Each cable makes a small loop below its socket. Water that creeps along a cable drips off the loop and not onto the board.
`;

/** One week in the tomato pot, a reading every three hours: drying by day, and watered on the fourth morning. */
export function moistureLog(): string {
  const rows = ["hour,reading,moisture_percent"];
  for (let hour = 0; hour <= 168; hour += 3) {
    const since = hour < 81 ? hour : hour - 81;
    const start = hour < 81 ? 1290 : 1215;
    const reading = Math.round(start + since * 13.6 + 38 * Math.sin(((hour - 8) / 24) * Math.PI * 2) + ((hour * 7) % 13) - 6);
    rows.push(`${hour},${reading},${Math.round(((2850 - reading) / (2850 - 1180)) * 100)}`);
  }
  return `${rows.join("\n")}\n`;
}

export const CUT_PLAN = `# Walnut desk tray, cutting plan

Zero is the top front left corner of the blank. The blank is 300 x 150 x 22 mm, held with double-sided tape on the spoilboard.

| Order | Cut | Tool | Speed | Feed | Depth per pass |
| --- | --- | --- | --- | --- | --- |
| 1 | Skim the top flat | 6 mm upcut | 18000 rpm | 2200 mm/min | 0.5 mm |
| 2 | Rough the pockets, leave 0.2 mm | 6 mm upcut | 18000 rpm | 1800 mm/min | 2.5 mm |
| 3 | Pocket walls, climb cut | 6 mm upcut | 18000 rpm | 1400 mm/min | full depth |
| 4 | Pen grooves and pocket floors | 12.7 mm bowl bit | 16000 rpm | 1500 mm/min | 1.5 mm |
| 5 | Corners the 6 mm bit cannot reach | 3.175 mm flat | 20000 rpm | 900 mm/min | 1 mm |
| 6 | Outline with four tabs | 6 mm upcut | 18000 rpm | 1500 mm/min | 2.5 mm |

About 1 hour 50 minutes on the machine. Run cut 1 in the air first.
`;

export const SLIDER_PARTS = `part,quantity,note
Aluminium extrusion 2040,1,cut to 300 mm and deburr both ends
V-slot wheels,4,two on eccentric spacers
M5 x 30 button head screws,4,wheel axles
M5 T-nuts for 20 mm extrusion,8,four per end block
M5 x 10 button head screws,8,end blocks to rail
NEMA 17 stepper motor,1,1.8 degree
TMC2209 stepper driver,1,quiet mode at 0.7 A
ESP32 development board,1,web page with start and speed
GT2 pulleys 20 teeth,2,one on the motor and one on a 608 bearing
608 bearings,1,idler
GT2 belt 6 mm,1.3 m,closed under the carriage
`;
