import type { KnowledgeBase, Note, User } from '@/payload-types'

type Account = Pick<User, 'role' | 'username' | 'displayName' | 'phone' | 'bio'>

export const accounts = [
  { phone: '+8613800000001', role: 'admin', username: 'siteadmin', displayName: '站务编辑' },
  {
    phone: '+8613800000002', role: 'creator', username: 'lincheng', displayName: 'Lin Cheng',
    bio: 'I walk cities with a small camera, recording streets and everyday life. In a new city, I always start with a ride on a loop bus.',
  },
  { phone: '+8613800000003', role: 'reader', username: 'xiaoyu', displayName: 'Xiaoyu' },
  {
    phone: '+8613800000011', role: 'creator', username: 'xuwen', displayName: 'Xu Wen',
    bio: 'I edit audio and used to host late-night radio. Here are my recording notes and listening guides for first-time concertgoers.',
  },
  {
    phone: '+8613800000012', role: 'creator', username: 'suhe', displayName: 'Su He',
    bio: 'I write about food in a small southern town. With one burner and six pots of herbs, I like working out recipes that feed one.',
  },
  {
    phone: '+8613800000013', role: 'creator', username: 'chenxu', displayName: 'Chen Xu',
    bio: 'I moved from book design to software and build small tools. I document the choices between a pencil sketch and the first reader’s visit.',
  },
] as const satisfies readonly Account[]

type Article = Pick<Note, 'title' | 'summary' | 'audience' | 'body'>
export type Book = Pick<KnowledgeBase, 'cover' | 'title' | 'description' | 'category' | 'price30' | 'price365'> & {
  author: Extract<(typeof accounts)[number], { role: 'creator' }>['username']
  notes: Article[]
}

export const books: Book[] = [
  {
    author: 'lincheng', cover: '/covers/01.svg', title: 'City Field Notes', category: 'Urban life',
    description: 'Start at your nearest corner and look closely at benches, stalls and sidewalks. Sketch, time and revisit familiar places to write a short biography of your neighborhood.',
    price30: 1990, price365: 12900,
    notes: [
      {
        title: 'Fifteen minutes on a street corner', audience: 'public',
        summary: 'Take a folded sheet of paper and record who passes by and who stays.',
        body: `Two benches stand at the end of the lane. One was full this afternoon. The other didn’t even hold a shopping bag. Just four steps apart, how different could they feel?

Spend five minutes drawing the fixed features. I drew each bench as a short line and marked the tree and bus stop on the left. For the next five minutes, add a dot when someone sits down and write the minutes beside it when they leave. Record movement without photographing faces.

I spent the last five minutes sitting on both benches. From the empty one, I couldn’t see the bus arrive. Tomorrow I’ll see if that explains the morning rush too.`,
      },
      {
        title: 'Mapping a neighborhood over time', audience: 'members',
        summary: 'Layer the morning and evening markets on one map to see the street change over a day.',
        body: `On your first walk, mark doorways, tree pits and crossings on a base map. Start at the same stretch of wall each time. Measure distances in steps and mark the direction in one corner.

Bring two sheets of tracing paper on the second walk. Draw the 7 a.m. stalls in orange. Save the blue pencil for stalls that only appear at dusk. Draw solid lines around carts and dotted lines around queues. Mark the gaps that open up when shoppers leave.

Holding the sheets up to the window, I found a florist and an umbrella repairer sharing a patch of shade half a day apart. Look for an overlap like this. Come back at the changeover and note who makes room first.`,
      },
      {
        title: 'Revisiting a shortcut', audience: 'members',
        summary: 'Use two fixed viewpoints to follow a path as it bends across a lawn.',
        body: `The dirt track from the flower bed to the bus stop ran straight in spring. After the rains it curved. I chose two different colored paving stones as viewpoints and took a picture from the same height at each, waiting for the path to clear.

On the back of each photo, record the dates of three visits, time since rain and locations of puddles. Once the ground dries, walk the paved route and count the traffic lights on both routes.

I crossed out “people are in a hurry.” All I could say for sure was that the bend went around a low spot. I left the rest blank until the next rain.`,
      },
    ],
  },
  {
    author: 'xuwen', cover: '/covers/02.svg', title: 'Podcasting from Scratch', category: 'Creative work',
    description: 'Record a clear monologue on your phone, then try a two-way interview. Includes sound checks, question exercises and an editing checklist.',
    price30: 2900, price365: 16900,
    notes: [
      {
        title: 'Find a quiet corner at home', audience: 'public',
        summary: 'Compare three recordings for echoes and steady background noise.',
        body: `Record the same sentence at the table, by the curtains and beside an open closet. “Today is Wednesday. I put the cup on the table.” Sit still for ten more seconds.

With headphones on, match the speaking volume of the three clips. Listen for a tail after “table,” then for a steady hum in the silence. More fabric nearby can help with the first. For the second, look for a fridge or fan.

Save your favorite as “seat reference.” Listening before the next session makes it easier to recreate the sound than memorizing a list of settings.`,
      },
      {
        title: 'Ask about a scene instead of a résumé', audience: 'members',
        summary: 'Use a work photo to find three follow-up questions in a single answer.',
        body: `With their permission, ask your guest to bring an old photo they can discuss in public. Start with “What had you just finished doing that day?” That gives them a small window of time to recall.

My guest said, “I’d just hauled the last box of books upstairs.” I circled “last,” “books” and “upstairs.” How long had the move taken? Which book did they keep? Had they ever gone back upstairs?

After recording, write down what each follow-up revealed. Start editing the opening with the sentence you most want to hear again.`,
      },
      {
        title: 'Replacing a pause', audience: 'members',
        summary: 'Use room tone to let an edited conversation breathe.',
        body: `Duplicate the project first. Find a stretch of room tone without voices or rustling clothes and place it on a separate track. Keep a sample for each location.

After cutting a repeated line, close your eyes and listen to the breaths on both sides. If the next sentence rushes in, move it back a little, fill the gap with room tone and add short fades at each join.

Listen again from the start of the previous sentence. If your edit makes a hesitant guest sound certain, put the pause back.`,
      },
    ],
  },
  {
    author: 'suhe', cover: '/covers/03.svg', title: 'Seasonal Cooking for One', category: 'Everyday life',
    description: 'Follow the seasons at the market and turn a handful of greens, half a tomato or a block of tofu into dinner. Each recipe includes quantities and a cooking sequence.',
    price30: 1500, price365: 9900,
    notes: [
      {
        title: 'Spring scallion noodles', audience: 'public',
        summary: 'Use two scallions twice. Infuse the oil with the whites and save the greens for the bowl.',
        body: `Gather 80 g dried noodles, two scallions, two teaspoons of oil and one teaspoon of light soy sauce. Wash and dry the scallions. Crush and chop the whites and thinly slice the greens.

Start the oil and whites in a cold pan over low heat. When the edges turn pale gold, pour the scallion oil into a heatproof bowl. Boil the noodles in the same pan. Add a tablespoon of cooking water to the bowl with the soy sauce and half the greens.

Drain and toss while hot. Taste, then sprinkle on the remaining greens. For spring sweetness, add a few tender pea pods near the end of cooking and drain them with the noodles once cooked.`,
      },
      {
        title: 'One summer tomato, two ways', audience: 'members',
        summary: 'Serve a ripe tomato both warm and cool over hot rice.',
        body: `Wash one large tomato. Dice half and thinly slice the rest. Toss the slices with half a teaspoon of rice vinegar and a pinch of salt. Let the juices collect. Have a bowl of hot rice and 100 g firm tofu ready.

Soften the diced tomato in a teaspoon of oil. Add half a bowl of water and the tofu broken into pieces. Cook through and reduce the sauce. Pour in the reserved tomato juices and taste before adding salt.

Spoon the hot tofu over the rice and fan the cool slices around the edge so each spoonful catches both temperatures.`,
      },
      {
        title: 'Chestnut and squash rice', audience: 'members',
        summary: 'Cooked chestnuts and skin-on squash give cold-weather rice a little bite.',
        body: `For one serving use 70 g rice, 80 g squash and four peeled, cooked chestnuts. Wash the squash and cut it into 2 cm cubes. Peel tough skin first. Break up the chestnuts by hand.

Rinse the rice and add your usual amount of water. Spread the squash over the rice and the chestnuts over the squash. Leave the layers intact and use the regular rice cooker cycle.

Fold from the edges down to the bottom with a rice paddle. Add a small spoonful of soy sauce and a few drops of sesame oil. In winter, sweet potato cubes work well too.`,
      },
    ],
  },
  {
    author: 'chenxu', cover: '/covers/04.svg', title: 'Exercises in Typography', category: 'Design',
    description: 'From an exhibition invitation to a long article on a phone, change one variable at a time to see how type size, line spacing and margins shape a page.',
    price30: 3200, price365: 19900,
    notes: [
      {
        title: 'An invitation in one type size', audience: 'public',
        summary: 'Write the title, date and address on paper strips and let spacing establish hierarchy.',
        body: `Make an invitation for an imaginary show. Write “Summer by the River,” “Saturday at three” and “7 White Tower Road” on three strips. Use one pen and keep the letters the same size.

Align the left edges, space the strips evenly and take a picture. Then move the date and address together without moving the title. Compare both pictures as phone thumbnails. Which makes the time and place easier to find?

Measure the gaps. Try the same exercise with a menu. Group a dish with its price before deciding how much space to leave before the next dish.`,
      },
      {
        title: 'A comfortable line length for Chinese text', audience: 'members',
        summary: 'Set one passage at three widths and notice where your eye hesitates on the return.',
        body: `Choose about 500 Chinese characters with numbers and quotation marks. Keep typeface, size and line height fixed and set samples at roughly 22, 32 and 42 characters per line.

Read aloud from the middle. Mark the margin whenever your eye skips a line. Shuffle the samples and ask another reader to try. Circle punctuation stranded at the beginning of a line and long numbers that overflow.

Try the smoothest sample on a real device. Limit text width in landscape, allow generous margins on narrow screens and reread the hardest passage.`,
      },
      {
        title: 'A grayscale test for the contents page', audience: 'members',
        summary: 'Remove color briefly to see where chapter names, page numbers and subsections sit.',
        body: `Print the contents in black and white or desaturate a screenshot. Squint a little. What turns dark first? In my first draft, twenty bold page numbers formed a black column that pulled my eye to the right.

I returned the numbers to regular weight and kept them right aligned. I added half a line above each chapter and kept the subsections evenly spaced. Cover the numbers to judge the heading hierarchy, then uncover them to see the whole page.

Read a subsection name to a friend and ask them to point to its page number. If their finger skips a line, narrow the gap between that heading and number.`,
      },
    ],
  },
  {
    author: 'suhe', cover: '/covers/05.svg', title: 'A Balcony Kitchen Garden', category: 'Everyday life',
    description: 'Track mint, basil and scallions on one square meter of balcony, from measuring sunlight and choosing pots to the first harvest.',
    price30: 1200, price365: 7900,
    notes: [
      {
        title: 'Map the sunlight before buying seeds', audience: 'public',
        summary: 'Find a home for each pot with a sheet of graph paper.',
        body: `Divide the balcony into six squares. On a sunny day, check every two hours from 8 a.m. to 4 p.m. Hold your hand above the pot rim. Draw a circle for a crisp shadow and a slash for diffuse light.

Trees shade the two squares by my railing in the afternoon. The little shelf by the window gets more sun. I keep basil there and mint in the afternoon shade. Secure the shelf and keep pots inside the railing.

Draw the map again when the season changes. The sunlight moves across the floor too.`,
      },
      {
        title: 'Give mint its own pot', audience: 'members',
        summary: 'Watch a healthy cutting grow roots in water and settle into soil.',
        body: `Cut a healthy stem with three or four pairs of leaves. Remove the bottom two pairs and put the lower nodes in clean water with the remaining leaves above it. Give it bright light away from direct afternoon sun. Change cloudy water promptly.

When several white roots reach 2–3 cm, use a small pot with drainage holes. Make a hole in damp soil, lower the roots into it, gently close the soil and water thoroughly. Watch whether the leaves stay upright as the cutting settles.

Mint sends out underground stems in every direction. I give it a pot of its own. When a stem reaches the rim, I take a cutting and find a use for another glass.`,
      },
      {
        title: 'Lift the scallion pot before watering', audience: 'members',
        summary: 'Check the weight of the pot and the moisture just below the surface.',
        body: `After the first thorough watering, let the pot drain. Lift it and remember the weight. Try again at the same time tomorrow. Feel one knuckle down into the soil and note whether it’s still damp.

Wind can lighten the surface quickly. If the soil below is damp and the pot feels heavy, I wait another half day. Once the pot is lighter and the top layer starts drying out, water slowly around the edge until water drains out. Empty the saucer.

Hang a card by the pot and note the weather at the last three waterings. You’ll have something to compare when the temperature changes.`,
      },
    ],
  },
  {
    author: 'xuwen', cover: '/covers/06.svg', title: 'Listening to Classical Music', category: 'Arts',
    description: 'Start with a tune you can hum. Follow it through changes in instruments, rhythm and form, then try listening to one recording in three ways.',
    price30: 2200, price365: 13900,
    notes: [
      {
        title: 'Wait for the melody to return', audience: 'public',
        summary: 'Listen to the first movement of Mozart’s Eine kleine Nachtmusik and trace a moment of recognition.',
        body: `Choose a recording of the first movement of Mozart’s Serenade in G major, K. 525. Pause after the opening unison phrase and draw its rise and turn in the air with your hand.

Keep listening. Make a dot on paper whenever the opening sounds familiar. The wait depends partly on whether the performers repeat the exposition. Trust your ear on the first pass and check the times afterward.

On the next pass, notice the ten seconds before each dot. Sometimes it feels like an easy walk home, sometimes like feet suddenly planted. You’re already hearing the structure.`,
      },
      {
        title: 'Follow one instrument in a quartet', audience: 'members',
        summary: 'Trace the melody between parts in a slow movement by Haydn.',
        body: `Find the second movement of Haydn’s Emperor Quartet, ideally with all four players visible. Listen to the opening theme and hum the first phrase you remember.

Watch the bows. Who sustains long notes and who makes small, rapid movements? As the theme drops lower, follow the cello even when the upper voices get busy.

Turn off the picture. Draw an arrow whenever the theme changes hands. Write a single impression like “lower” or “brighter” by each arrow. Turn the picture back on to check.`,
      },
      {
        title: 'A chart of tone colors for Boléro', audience: 'members',
        summary: 'Follow the instruments carrying the tune over a repeating rhythm.',
        body: `A snare drum sets the pulse at the beginning of Ravel’s Boléro. Start at a comfortably low volume to leave room for the crescendo. Tap along with the drum on your first listen.

On the second pass, draw three columns for the time each tune begins, the image its sound evokes and your guess at the instrument. For the opening flute I wrote “air across a bottle.” When the clarinet took over, I wrote “rounder edges.”

When several instruments play together, give one moment two colors. Watch a performance and locate the first blend of sounds you noticed.`,
      },
    ],
  },
  {
    author: 'lincheng', cover: '/covers/07.svg', title: 'Travel Photography Notebook', category: 'Photography',
    description: 'Walk a street with one lens. Work with midday sun, moving windows and changing evening light. Come home with six pictures that tell the story of a trip.',
    price30: 2490, price365: 15900,
    notes: [
      {
        title: 'One street at three distances', audience: 'public',
        summary: 'Move from a wide view to a door handle to give a sequence a beginning and an end.',
        body: `Start with a wide shot from the corner. Include the direction of the street and buildings on both sides to orient the viewer. Walk in, pick a shop and photograph its entrance with a little of the surrounding street.

Find a detail that only shows up close. My third picture showed a crescent of worn paint below the handle of an old wooden door. Ask the shopkeeper before taking close-ups of private property.

Look for a recurring detail. Red trim on an eave, red paint on a door frame and a red cord on a handle can tie all three distances together.`,
      },
      {
        title: 'Look for the edge of shade at noon', audience: 'members',
        summary: 'Walk under an arcade and practice controlling the brightest part of the frame.',
        body: `From the shade of an arcade, find a pale wall in direct sun. Tap the bright wall on your phone to meter it, then lower the exposure until its texture returns.

Keep the line between light and shadow in place and take an empty frame. For the second picture, wait for a brightly colored car to pass through the sun. Finally, step out a little so the dark area fills only one corner.

Compare thumbnails. Enlarge the one with the clearest subject and check the highlights. If the shadows feel heavy, change angles to catch light reflected from a white wall opposite.`,
      },
      {
        title: 'From two hundred travel photos to six', audience: 'members',
        summary: 'Edit twice, first by place and then by rhythm, to give similar pictures a fair chance.',
        body: `Group the pictures by place. From each group, copy one picture that brings back a sound into a new album. Keep the originals. At the ferry landing, I chose the moment the mooring rope pulled taut.

Make six slots for arrival, orientation, approach, pause, change and departure. Place your favorite first and see what’s missing on either side. Try a ticket on a table between two panoramas.

Look through the sequence backward. Remove one photograph. If the story stays the same, give another scene a turn.`,
      },
    ],
  },
  {
    author: 'chenxu', cover: '/covers/08.svg', title: 'An Independent Developer’s Journal', category: 'Technology',
    description: 'Follow a reading highlights tool from sketch to release. Explore scope decisions, usability interviews and the last check before launch.',
    price30: 3900, price365: 22900,
    notes: [
      {
        title: 'Week one, find one highlight', audience: 'public',
        summary: 'Use a real passage to decide what belongs in the first release.',
        body: `On Monday I listed seventeen features. By Wednesday I still couldn’t find a sentence I’d copied last week. I taped a question to my screen. “If all I remember is a bridge, can I find the book and page?”

I started with ten of my own excerpts, keeping the text, book and page number. I built a search box and a results list. Opening a result let me copy the source. Tags, covers and statistics went into another document.

A friend tried it on Friday. He searched for “by the bridge.” The text said “near the bridge.” Now I had a task for next week. Make it easy to remove a word and try again after an empty search.`,
      },
      {
        title: 'Week two, watch a search fail', audience: 'members',
        summary: 'Break a ten-minute trial into observations you can check later.',
        body: `Prepare fictional excerpts and get permission before recording. Give just one task. “Find the page about the bridge and send me the source.” Then mute your microphone and give the reader time to think.

I divided my paper into columns for elapsed seconds, actions on the screen and the reader’s exact words. At nineteen seconds the search returned nothing. At twenty-five he clicked Back and said, “I want to try another word.”

Only afterward did I add a fourth column for changes to test. Next time I’ll leave the original query in the box and see how many people still need the Back button.`,
      },
      {
        title: 'Week three, start on a clean device', audience: 'members',
        summary: 'Check the first visit, export and recovery with a fresh set of test data.',
        body: `Before release I opened the tool in a fresh browser profile. With no excerpts, the screen said “Total 0.” I replaced that with “Add your first excerpt” and put an example next to it.

Add three test entries containing line breaks, quotation marks and Chinese book title marks. Export them and import them into another empty profile. Compare each passage and page number with the original. Import the file again to see how duplicates are handled.

Finally, record the version, sample, expected result and actual result. If even one passage goes missing, postpone the release and keep that sample as a regression test.`,
      },
    ],
  },
]
