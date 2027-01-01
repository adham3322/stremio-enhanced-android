# what there is to train on, and how large
for d in https://download.blender.org/demo/movies/ https://download.blender.org/demo/movies/ToS/ https://download.blender.org/demo/movies/BBB/ https://download.blender.org/durian/movies/ https://download.blender.org/ED/ https://download.blender.org/mango/ https://download.blender.org/peach/bigbuckbunny_movies/; do
  echo "== $d"; curl -sSL -m 30 "$d" | grep -oE 'href="[^"?]+"[^\n]*' | sed 's/<[^>]*>/ /g' | cut -c1-170 | head -60
done
for q in "astronaut interview" "launch pad workers" "earth views 4k" "engineers laboratory" "training astronauts" "forest aerial"; do
  echo "== nasa $q"; curl -sSL -m 30 -G "https://images-api.nasa.gov/search" --data-urlencode "q=$q" --data-urlencode media_type=video --data-urlencode year_start=2018 | python3 -c '
import json,sys
for i in json.load(sys.stdin)["collection"]["items"][:8]:
    d=i["data"][0]; print(d["nasa_id"],"|",d["title"][:70],"|",d.get("center"))'
done
